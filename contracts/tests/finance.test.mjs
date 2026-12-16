import {test} from 'node:test';
import assert from 'node:assert/strict';
import {id,ZeroHash,ZeroAddress} from 'ethers';
import {fixture,handles} from '../finance/fixture.mjs';
import {finance,supply,tokenArgs,commitment,event} from '../finance/runner.mjs';
import {rehearse} from '../finance/rehearsal.mjs';

const [owner,trader,a,b,c]=handles;
const salt=id('fixture-only deterministic salt');
const project=id('example proposal');
const create=async options=>finance(await fixture(options));
async function withPool(){
  const f=await create();
  const token=await f.deploy('TalvaFixedSupply',tokenArgs(owner));
  const pool=await f.deploy('TalvaSwap',[token.to]);
  return {...f,token,pool};
}
async function loanTerms(){
  const f=await create();
  const token=await f.deploy('TalvaFixedSupply',tokenArgs(owner));
  const args=[token.to,trader,100,105,250,10,5];
  const loan=await f.deploy('TalvaLend',args);
  return {...f,token,loan,args};
}

test('Five-product lifecycle reconciles native and token balances in the Shanghai EVM',async()=>{
  const result=await rehearse(await fixture());
  assert.equal(result.traderNetAtlvBeforeGas,'3646560697192805748');
  assert.equal(result.traderTokenUnits,'144519711');
  assert.equal(Object.keys(result.contracts).length,6);
});

test('All five constructors reject a foreign chain and a missing PQ registry',async()=>{
  const contracts=[['TalvaSwap',[owner]],['TalvaLend',[a,b,1,1,1,4,4]],['TalvaID',[]],
    ['TalvaFlow',[trader,2]],['TalvaGrant',[trader,project,[a,b,c],4,2]]];
  for(const [options,reason] of [[{chainId:1},'WrongChain'],[{registryEnabled:false},'NotPlainPQAccount']]){
    const f=await create(options);
    for(const [name,args] of contracts) await f.deploy(name,args,0n,reason);
  }
});

test('Swap and Lend pin the six-decimal fixed-supply template and refuse a changed supply',async()=>{
  const f=await create();
  const token=await f.deploy('TalvaFixedSupply',tokenArgs(owner,supply-1n));
  for(const address of [token.to,owner,ZeroAddress]){
    await f.deploy('TalvaSwap',[address],0n,'UnsupportedToken');
    await f.deploy('TalvaLend',[address,a,1,1,1,4,4],0n,'UnsupportedToken');
  }
});

test('Swap seeding, exact allowances, deadlines and minimum output are enforced atomically',async()=>{
  const {token,pool,read,call,balance,approve}=await withPool();
  const before=await balance(owner);
  await call(pool,trader,'swap',[true,10,1,100],10n,'Empty');
  await call(pool,trader,'add',[300,1,100],100n,'SeederOnly');
  await call(pool,owner,'add',[300,1,99],100n,'Deadline');
  await call(pool,owner,'add',[300,101,100],100n,'Bounds');
  await approve(token,owner,pool,301);
  await call(pool,owner,'add',[300,100,100],100n,'ExactApprovalRequired');
  assert.equal(await balance(owner),before);
  assert.equal(await read(token,'allowance',owner,pool.to),301n);
  await approve(token,owner,pool,300);
  await call(pool,owner,'add',[300,100,100],100n);
  assert.equal(await read(token,'allowance',owner,pool.to),0n);
  const quoted=await read(pool,'quote',true,10);
  assert.equal(quoted,27n);
  await call(pool,trader,'swap',[true,10,quoted+1n,100],10n,'Bounds');
  await call(pool,trader,'swap',[true,10,quoted,100],9n,'Bounds');
  await call(pool,trader,'swap',[false,10,1,100],1n,'Bounds');
  await call(pool,trader,'swap',[true,10,0,100],10n,'Bounds');
  await call(pool,trader,'swap',[true,10,1,99],10n,'Deadline');
  await call(pool,owner,'remove',[101,1,1,100],0n,'Bounds');
  await call(pool,owner,'remove',[100,101,300,100],0n,'Bounds');
  await call(pool,trader,'remove',[1,1,1,100],0n,'Bounds');
  assert.equal(await balance(pool.to),100n);
  assert.equal(await read(token,'balanceOf',pool.to),300n);
  assert.equal(await read(pool,'totalShares'),100n);
  assert.equal(await balance(owner),before-100n);
});

test('A second liquidity provider pays the ceiling ratio, receives floor shares and exits without dust',async()=>{
  const {token,pool,read,call,balance,approve}=await withPool();
  await approve(token,owner,pool,301);
  await call(pool,owner,'add',[301,100,100],100n);
  await call(token,owner,'transfer',[trader,4]);
  await approve(token,trader,pool,4);
  await call(pool,trader,'add',[3,1,100],1n,'Bounds');
  await call(pool,trader,'add',[4,1,100],1n);
  assert.equal(await read(pool,'shares',trader),1n);
  await call(pool,trader,'remove',[1,1,4,100],0n,'Bounds');
  await call(pool,trader,'remove',[1,1,3,100]);
  await call(pool,owner,'remove',[100,100,302,100]);
  assert.equal(await balance(pool.to),0n);
  assert.equal(await read(token,'balanceOf',pool.to),0n);
  assert.equal(await read(token,'balanceOf',trader),3n);
  assert.equal(await read(token,'balanceOf',owner),supply-3n);
  await call(pool,trader,'add',[4,1,100],1n,'SeederOnly');
});

test('Alternating fixed-size trades conserve both assets, charge the embedded fee and never decrease k',async()=>{
  const {token,pool,read,call,balance,approve}=await withPool();
  const initial=await balance(trader);
  let x=1_000_000n,y=2_000_000n;
  await approve(token,owner,pool,y);
  await call(pool,owner,'add',[y,x,100],x);
  for(let i=0n;i<16n;i++){
    const buy=i%2n===0n,input=(buy?800n:550n)+i*41n;
    const output=await read(pool,'quote',buy,input);
    const [from,to]=buy?[x,y]:[y,x];
    assert.equal(output,input*997n*to/(from*1000n+input*997n));
    if(!buy)await approve(token,trader,pool,input);
    const r=await call(pool,trader,'swap',[buy,input,output,100],buy?input:0n);
    event(r,pool,'Swapped',[trader,buy,input,output]);
    const prior=x*y;
    x+=buy?input:-output;
    y+=buy?-output:input;
    assert.ok(x*y>=prior);
    assert.equal(await read(pool,'nativeReserve'),x);
    assert.equal(await read(pool,'tokenReserve'),y);
    assert.equal(await balance(pool.to),x);
    assert.equal(await read(token,'balanceOf',pool.to),y);
    assert.equal(await balance(trader)+x,initial+1_000_000n);
    assert.equal(await read(token,'balanceOf',trader)+y,2_000_000n);
  }
});

test('Lend refuses unsafe terms, unfunded offers and mismatched collateral',async()=>{
  const {args,token,loan,deploy,read,call,balance,approve}=await loanTerms();
  for(const [i,v] of [[1,owner],[2,0],[2,supply+1n],[3,99],[3,201],[4,0],[4,2n**112n],[5,3],[5,1001],[6,3],[6,1000001]]){
    await deploy('TalvaLend',args.with(i,v),0n,'Terms');
  }
  await call(loan,trader,'fund',[],0n,'Denied');
  await call(loan,owner,'fund',[],0n,'ExactApprovalRequired');
  assert.equal(await read(loan,'stage'),0n);
  await approve(token,owner,loan,100);
  await call(loan,owner,'fund');
  await call(loan,owner,'fund',[],0n,'Denied');
  await call(loan,trader,'borrow',[],249n,'Denied');
  await call(loan,trader,'borrow',[],251n,'Denied');
  await call(loan,a,'borrow',[],250n,'Denied');
  assert.equal(await read(loan,'stage'),1n);
  assert.equal(await read(token,'balanceOf',loan.to),100n);
  assert.equal(await balance(loan.to),0n);
});

test('Lend expiry excludes borrowing and allows one lender refund independent of caller',async()=>{
  const {loan,token,advance,call,read,approve}=await loanTerms();
  await approve(token,owner,loan,100);
  await call(loan,owner,'fund');
  await advance(109);
  await call(loan,trader,'reclaim',[],0n,'Denied');
  await advance(110);
  await call(loan,trader,'borrow',[],250n,'Denied');
  const refund=await call(loan,a,'reclaim');
  event(refund,loan,'Transition',[5,0]);
  assert.equal(await read(token,'balanceOf',owner),supply);
  await call(loan,owner,'reclaim',[],0n,'Denied');
});

test('Lend default begins at the exact due height and can only credit the lender once',async()=>{
  const {loan,token,advance,call,balance,read,approve}=await loanTerms();
  const start=await balance(owner);
  await approve(token,owner,loan,100);
  await call(loan,owner,'fund');
  await advance(109);
  await call(loan,trader,'borrow',[],250n);
  await advance(113);
  await call(loan,owner,'settleDefault',[],0n,'Denied');
  await call(loan,trader,'repay',[],0n,'ExactApprovalRequired');
  assert.equal(await read(loan,'stage'),2n);
  assert.equal(await balance(loan.to),250n);
  await advance(114);
  await call(loan,trader,'repay',[],0n,'Denied');
  const r=await call(loan,b,'settleDefault');
  event(r,loan,'Transition',[4,114]);
  assert.equal(await balance(owner),start+250n);
  assert.equal(await balance(loan.to),0n);
  assert.equal(await read(token,'balanceOf',trader),100n);
  await call(loan,a,'settleDefault',[],0n,'Denied');
});

test('Flow rejects unsupported terms, invalid accounts and an unfunded stream',async()=>{
  const {deploy,balance,registered}=await create();
  const before=await balance(owner);
  for(const [recipient,term,value] of [[owner,4,1n],[trader,4,0n],[trader,1,2n],[trader,1000001,1n]])
    await deploy('TalvaFlow',[recipient,term],value,'Terms');
  registered.delete(trader);
  await deploy('TalvaFlow',[trader,4],10n,'NotPlainPQAccount');
  assert.equal(await balance(owner),before);
});

test('Flow rounds down until maturity, pays only the recipient and retries a blocked payout exactly once',async()=>{
  const {deploy,advance,call,read,balance,registered}=await create();
  const before=await balance(trader),trigger=await balance(a);
  const stream=await deploy('TalvaFlow',[trader,3],10n);
  await call(stream,trader,'claim',[],0n,'NothingVested');
  await advance(101);
  event(await call(stream,a,'claim'),stream,'Paid',[trader,3,3]);
  await call(stream,trader,'claim',[],0n,'NothingVested');
  await advance(102);
  event(await call(stream,owner,'claim'),stream,'Paid',[trader,3,6]);
  await advance(103);
  registered.delete(trader);
  await call(stream,b,'claim',[],0n,'NotPlainPQAccount');
  assert.equal(await balance(stream.to),4n);
  registered.add(trader);
  assert.equal(await read(stream,'claimable'),4n);
  event(await call(stream,a,'claim'),stream,'Paid',[trader,4,10]);
  assert.equal(await balance(stream.to),0n);
  assert.equal(await balance(trader),before+10n);
  assert.equal(await balance(a),trigger);
  await advance(150);
  await call(stream,trader,'claim',[],0n,'NothingVested');
});

test('ID labels are canonical ASCII, beginning with a letter, from 3 to 32 bytes',async()=>{
  const {deploy,call,read}=await create();
  const names=await deploy('TalvaID');
  for(const label of ['a00','worker1','z'.repeat(32)])
    assert.equal(await read(names,'keyOf',label),id(label));
  for(const label of ['','a','00a','ABC','a.bb','a-b','a_b','abc ','x'.repeat(33),'ma\u0456n'])
    await call(names,a,'keyOf',[label],0n,'BadLabel');
});

test('ID binds the sender, registry, label and salt and enforces the exact reveal window',async()=>{
  const {deploy,advance,call,read}=await create();
  const names=await deploy('TalvaID'),second=await deploy('TalvaID');
  const label='sample7',digest=commitment(names.to,b,label,salt);
  await call(names,b,'commit',[ZeroHash],0n,'BadCommitment');
  await call(names,b,'commit',[digest]);
  await call(second,b,'commit',[digest]);
  await call(names,c,'commit',[digest]);
  await call(names,b,'reveal',[label,salt],0n,'BadCommitment');
  await advance(101);
  for(const [instance,who,name,secret] of [[second,b,label,salt],[names,c,label,salt],
    [names,b,'wrong',salt],[names,b,label,ZeroHash],[names,b,label,id('wrong')]]){
    await call(instance,who,'reveal',[name,secret],0n,'BadCommitment');
  }
  await advance(200);
  await call(names,b,'reveal',[label,salt]);
  assert.deepEqual(await read(names,'requests',b),[ZeroHash,0n]);
  await call(names,b,'reveal',[label,salt],0n,'BadCommitment');
  await call(names,c,'commit',[commitment(names.to,c,'other',salt)]);
  await advance(301);
  await call(names,c,'reveal',['other',salt],0n,'BadCommitment');
});

test('ID leases can only be renewed by the current holder while active and expire before reassignment',async()=>{
  const {deploy,advance,call,read}=await create();
  const names=await deploy('TalvaID');
  const label='sample7';
  for(const who of [a,b])await call(names,who,'commit',[commitment(names.to,who,label,salt)]);
  await advance(101);
  await call(names,a,'reveal',[label,salt]);
  await call(names,b,'reveal',[label,salt],0n,'Occupied');
  await call(names,b,'renew',[label],0n,'Occupied');
  await advance(104);
  await call(names,a,'renew',[label]);
  assert.deepEqual(await read(names,'resolve',label),[a,100104n]);
  await advance(100103);
  await call(names,b,'commit',[commitment(names.to,b,label,id('next'))]);
  await advance(100104);
  await call(names,a,'renew',[label],0n,'Occupied');
  assert.deepEqual(await read(names,'resolve',label),[ZeroAddress,0n]);
  await call(names,b,'reveal',[label,id('next')]);
  assert.deepEqual(await read(names,'resolve',label),[b,200104n]);
});

test('Grant excludes duplicate, missing, sponsor and beneficiary votes and invalid terms',async()=>{
  const {deploy,balance,registered}=await create();
  const args=[trader,project,[a,b,c],4,2];
  const before=await balance(owner);
  for(const [index,value] of [[0,owner],[1,ZeroHash],[2,[a,b]],[2,[a,b,a]],[2,[a,b,owner]],
    [2,[a,b,trader]],[2,handles],[3,3],[3,100001],[4,1],[4,100001]]){
    await deploy('TalvaGrant',args.with(index,value),200n,'Terms');
  }
  await deploy('TalvaGrant',args,0n,'Terms');
  registered.delete(a);
  await deploy('TalvaGrant',args,200n,'NotPlainPQAccount');
  assert.equal(await balance(owner),before);
});

test('Grant voting binds the project and enforces a strict majority, close, delay and one settlement',async()=>{
  const {deploy,call,read,balance,advance}=await create();
  const before=await balance(trader);
  const grant=await deploy('TalvaGrant',[trader,project,[a,b,c],4,2],350n);
  assert.equal(await read(grant,'threshold'),2n);
  for(const who of [owner,trader,handles[6]])await call(grant,who,'vote',[project,true],0n,'Denied');
  await call(grant,b,'vote',[id('wrong'),true],0n,'Denied');
  await call(grant,a,'vote',[project,true]);
  await call(grant,a,'vote',[project,false],0n,'Denied');
  await advance(103);
  await call(grant,b,'vote',[project,true]);
  await advance(104);
  await call(grant,c,'vote',[project,false],0n,'Denied');
  assert.equal(await read(grant,'approvals'),2n);
  assert.equal(await read(grant,'rejections'),0n);
  await advance(105);
  await call(grant,owner,'settle',[],0n,'Denied');
  await advance(106);
  const r=await call(grant,c,'settle');
  event(r,grant,'Settled',[trader,350,true]);
  await call(grant,trader,'settle',[],0n,'Denied');
  assert.equal(await balance(trader),before+350n);
  assert.equal(await balance(grant.to),0n);
});

test('A tied Grant ballot refunds the sponsor and keeps funds locked while the payee is unregistered',async()=>{
  const {deploy,call,read,balance,advance,registered}=await create();
  const before=await balance(owner),target=await balance(trader);
  const voters=handles.slice(2,6);
  const grant=await deploy('TalvaGrant',[trader,project,voters,4,2],500n);
  for(const [i,voter] of voters.entries())await call(grant,voter,'vote',[project,i<2]);
  assert.equal(await read(grant,'threshold'),3n);
  assert.equal(await read(grant,'rejections'),2n);
  await advance(106);
  registered.delete(owner);
  await call(grant,trader,'settle',[],0n,'NotPlainPQAccount');
  assert.equal(await balance(grant.to),500n);
  registered.add(owner);
  event(await call(grant,trader,'settle'),grant,'Settled',[owner,500,false]);
  assert.equal(await balance(owner),before);
  assert.equal(await balance(trader),target);
  assert.equal(await balance(grant.to),0n);
});
