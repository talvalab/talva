import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Mainnet,createCustomCommon,Hardfork} from '@ethereumjs/common';
import {createVM} from '@ethereumjs/vm';
import {createBlock} from '@ethereumjs/block';
import {createAccount,createAddressFromString} from '@ethereumjs/util';
import {Interface,id,getBytes,concat,hexlify} from 'ethers';
import {buildConsumer} from '../consumer/artifacts.mjs';
import {address} from '../../packages/sdk/index.ts';
import {createHash} from 'node:crypto';
import {parseSplit,reserveSplit,splitKey,splitOperation,verifiedRound,verifySplit} from '../consumer/split.mjs';

const addr=createAddressFromString, starting=100000n;
const accounts=Array.from({length:12},(_,i)=>'0x'+(i+1).toString(16).repeat(40));
const [owner,payout,actor,cold,other]=accounts;
const compiled=buildConsumer();
const registrySelector=id('isPQAccount(address)').slice(2,10);
async function fixture(chainId=771811,registryEnabled=true){
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const registered=new Set(accounts);
  const registry={address:'0x'+'101'.padStart(40,'0'),function:({data})=>{
    const h=Buffer.from(data).toString('hex');
    const ok=h.length===72&&h.slice(0,32)===registrySelector+'0'.repeat(24)&&registered.has('0x'+h.slice(32));
    return {executionGasUsed:3000n,returnValue:Buffer.concat([Buffer.alloc(31),Buffer.of(+ok)])};
  }};
  const vm=await createVM({common,evmOpts:{customPrecompiles:registryEnabled?[registry]:[]}});
  for(const who of accounts) await vm.stateManager.putAccount(addr(who),createAccount({balance:starting}));
  const block=h=>createBlock({header:{number:BigInt(h),timestamp:100000n}},{common});
  const balance=async who=>(await vm.stateManager.getAccount(typeof who==='string'?addr(who):who))?.balance??0n;
  async function deploy(name,args=[],value=0n,ok=true){
    const artifact=compiled[name], abi=new Interface(artifact.abi);
    const r=await vm.evm.runCall({caller:addr(owner),block:block(100),value,gasLimit:3000000n,
      data:getBytes(concat(['0x'+artifact.bytecode,abi.encodeDeploy(args)]))});
    assert.equal(!r.execResult.exceptionError,ok,name+' deployment');
    return {abi,to:r.createdAddress};
  }
  function safe(args=[payout,actor,cold,3],value=350n,ok=true){return deploy('SafeSend',args,value,ok)}
  async function call({abi,to},who,method,h,{args=[],value=0n,ok=true,data}={}){
    const r=await vm.evm.runCall({caller:addr(who),to,block:block(h),value,gasLimit:1000000n,
      data:getBytes(data??abi.encodeFunctionData(method,args))});
    assert.equal(!r.execResult.exceptionError,ok,method+' at '+h);
    return r.execResult;
  }
  return {safe,deploy,balance,call,registered,code:who=>vm.stateManager.getCode(who)};
}

test('Safe Send is devnet-only; cannot start without four distinct registered identities, value or valid delay',async()=>{
  await (await fixture(1)).safe(undefined,350n,false);
  await (await fixture(771811,false)).safe(undefined,350n,false);
  const f=await fixture();
  for(const args of [[payout,actor,cold,2],[payout,actor,cold,2592001],[owner,actor,cold,3],
    [payout,payout,cold,3],[payout,actor,actor,3],[payout,owner,cold,3],[payout,actor,owner,3]]) {
    await f.safe(args,350n,false);
  }
  await f.safe(undefined,0n,false);
  f.registered.delete(cold);
  await f.safe(undefined,350n,false);
  assert.equal(await f.balance(owner),starting);
});

test('Safe Send: only the return actor may return the full principal to cold before maturity',async()=>{
  const f=await fixture(), c=await f.safe();
  assert.equal(await f.balance(c.to),350n);
  for(const who of [owner,payout,cold,other]) await f.call(c,who,'returnToCold',102,{ok:false});
  await f.call(c,other,'settle',102,{ok:false});
  await f.call(c,actor,'returnToCold',102);
  await f.call(c,actor,'returnToCold',102,{ok:false});
  await f.call(c,other,'settle',103,{ok:false});
  assert.equal(await f.balance(cold),starting+350n);
  assert.equal(await f.balance(owner),starting-350n);
  assert.equal(await f.balance(actor),starting);
  assert.equal(await f.balance(payout),starting);
  assert.equal(await f.balance(c.to),0n);
});

test('Safe Send: exact maturity is deterministic for either transaction ordering',async()=>{
  for(const returnFirst of [true,false]){
    const f=await fixture(), c=await f.safe();
    assert.equal(c.abi.decodeFunctionResult('unlockHeight',(await f.call(c,other,'unlockHeight',102)).returnValue)[0],103n);
    await f.call(c,other,'settle',102,{ok:false});
    const returnAtBoundary=()=>f.call(c,actor,'returnToCold',103,{ok:false});
    const settleAtBoundary=()=>f.call(c,other,'settle',103);
    if(returnFirst){await returnAtBoundary();await settleAtBoundary()}
    else{await settleAtBoundary();await returnAtBoundary()}
    await f.call(c,other,'settle',104,{ok:false});
    assert.equal(await f.balance(payout),starting+350n);
    assert.equal(await f.balance(cold),starting);
    assert.equal(await f.balance(c.to),0n);
  }
});

test('Safe Send: invalid destination record fails closed without losing escrow',async()=>{
  for(const [method,who,recipient,h] of [['returnToCold',actor,cold,102],['settle',other,payout,103]]){
    const f=await fixture(), c=await f.safe();
    f.registered.delete(recipient);
    await f.call(c,who,method,h,{ok:false});
    assert.equal(await f.balance(c.to),350n);
    f.registered.add(recipient);
    await f.call(c,who,method,h);
    assert.equal(await f.balance(recipient),starting+350n);
  }
});

test('Split Pay: minimum and maximum distributions give exact credits and retain no principal',async()=>{
  const f=await fixture(), c=await f.deploy('SplitPay');
  for(const n of [2,8]){
    const recipients=accounts.slice(1,n+1), amounts=recipients.map((_,i)=>BigInt(i+1));
    const total=amounts.reduce((a,b)=>a+b,0n), before=await f.balance(owner);
    const snapshot=await Promise.all(recipients.map(f.balance));
    const r=await f.call(c,owner,'split',101,{args:[recipients,amounts],value:total});
    assert.equal(r.logs.length,n+1);
    for(let i=0;i<n;i++) assert.equal(await f.balance(recipients[i]),snapshot[i]+amounts[i]);
    assert.equal(await f.balance(owner),before-total);
    assert.equal(await f.balance(c.to),0n);
  }
});

test('Split Pay rejects unsupported chain and gives no partial payment for invalid input',async()=>{
  await (await fixture(1)).deploy('SplitPay',[],0n,false);
  await (await fixture(771811,false)).deploy('SplitPay',[],0n,false);
  const f=await fixture(), c=await f.deploy('SplitPay');
  f.registered.delete(other);
  const cases=[
    [[payout],[3],3], [[payout,cold],[3],3], [[payout,cold],[3,2],4],
    [[payout,cold],[3,2],6], [[payout,cold],[3,0],3], [[payout,payout],[3,2],5],
    [[payout,other],[3,2],5], [[payout,owner],[3,2],5], [[payout,'0x'+'0'.repeat(40)],[3,2],5],
    [[payout,cold],[3,2],0], [accounts.slice(1,10),Array(9).fill(1),9],
  ];
  for(const [dest,amounts,value] of cases){
    const r=await f.call(c,owner,'split',101,{args:[dest,amounts],value:BigInt(value),ok:false});
    assert.equal(r.logs?.length??0,0);
    assert.equal(await f.balance(payout),starting);
    assert.equal(await f.balance(cold),starting);
    assert.equal(await f.balance(owner),starting);
    assert.equal(await f.balance(c.to),0n);
  }
});

const fullId=who=>who.slice(2).padStart(64,'0');
function samplePlan(n=2){
  const recipients=accounts.slice(1,n+1).map((who,i)=>({address:address(fullId(who)),atlv:String(i+1)}));
  return {format:'talva-split/1',network:'talva-devnet-1',recipients,
    totalAtlv:String(n*(n+1)/2),maxFeeAtlv:'5000000'};
}

test('Split runner only accepts exact devnet plan exports with distinct full recipients',()=>{
  const p=samplePlan(), [a,b]=p.recipients;
  const text=JSON.stringify(p);
  assert.deepEqual(parseSplit(text+'\n'),p);
  const max=100n*10n**18n-10100000n;
  const boundary=total=>JSON.stringify({...p,totalAtlv:String(total),recipients:[a,{...b,atlv:String(total-1n)}]});
  assert.equal(parseSplit(boundary(max)).totalAtlv,String(max));
  assert.throws(()=>parseSplit(boundary(max+1n)),/fee ceilings/);
  const wider=address('f'.repeat(24)+payout.slice(2));
  for(const altered of [samplePlan(1),samplePlan(9),{...p,totalAtlv:'030'},{...p,network:'other'},
    {...p,totalAtlv:'4'},{...p,maxFeeAtlv:'5000001'},{...p,extra:'unknown'},
    {...p,recipients:[a,a]},{...p,recipients:[a,{...b,address:wider}]},
    {...p,recipients:[a,{...b,address:b.address.slice(0,-1)+'!'}]},
    {...p,recipients:[a,{...b,atlv:'0'}]},{...p,recipients:[a,{...b,atlv:2}]},
    {...p,recipients:[a,{...b,atlv:'02'}]},{...p,recipients:[a,{...b,atlv:'1.0'}]},
    {...p,recipients:[a,{...b,atlv:String(2n**256n)}]}]){
    assert.throws(()=>parseSplit(JSON.stringify(altered)));
  }
  assert.throws(()=>parseSplit(text.replace('"totalAtlv":','"totalAtlv":"1","totalAtlv":')));
  assert.throws(()=>splitOperation(p,other,fullId(payout),new Interface(compiled.SplitPay.abi)));
});

test('Split runner uses a single native-value call and reconciles every event with a single debit',async()=>{
  const f=await fixture(),c=await f.deploy('SplitPay');
  assert.equal(Buffer.from(await f.code(c.to)).toString('hex'),compiled.SplitPay.runtime);
  for(const count of [2,8]){
    const plan=parseSplit(JSON.stringify(samplePlan(count))), contract=c.to.toString(), sender=fullId(owner);
    const op=splitOperation(plan,contract,sender,c.abi);
    assert.equal(op.kind,'evm-call');
    assert.equal(op.to,contract);
    assert.equal(op.maxFeePerGas,'1');
    assert.equal(op.priorityFeePerGas,'0');
    assert.equal(op.gasLimit,plan.maxFeeAtlv);
    const payees=accounts.slice(1,count+1);
    const before={nonce:'2',balance:String(await f.balance(owner)),credits:await Promise.all(payees.map(f.balance))};
    const execution=await f.call(c,owner,'split',101,{value:BigInt(op.value),data:'0x'+op.data});
    assert.equal(await f.balance(c.to),0n);
    // EthereumJS runs the transfer. Synthetic node-dependent fields test receipt checks only.
    const id='a'.repeat(64), record={sender,contract,id,before};
    const logs=execution.logs.map(([emitter,topics,data])=>({
      address:hexlify(emitter),topics:topics.map(t=>hexlify(t)),data:hexlify(data)
    }));
    const receipt={txId:id,status:'success',kind:op.kind,sender,payer:sender,to:contract,value:op.value,
      height:101,gasUsed:'500',fee:'500',logs};
    const after={nonce:'3',balance:String((await f.balance(owner))-500n),credits:await Promise.all(payees.map(f.balance))};
    const verified=verifySplit(plan,c.abi,record,receipt,after);
    assert.equal(verified.feeAtlv,'500');
    assert.equal(verified.senderDebitAtlv,String(BigInt(op.value)+500n));
    for(const altered of [{...receipt,status:'reverted'},{...receipt,txId:'b'.repeat(64)},
      {...receipt,payer:fullId(cold)},{...receipt,fee:'501'},{...receipt,logs:logs.slice(1)},
      {...receipt,logs:[...logs].reverse()},{...receipt,value:'1000'}]){
      assert.throws(()=>verifySplit(plan,c.abi,record,altered,after));
    }
    for(const altered of [{...after,nonce:'4'},{...after,balance:String(BigInt(after.balance)-500n)},
      {...after,credits:before.credits}]) assert.throws(()=>verifySplit(plan,c.abi,record,receipt,altered));
  }
});

test('Split runner remembers the same distribution across reorderings and rejects a second reservation',()=>{
  const p=samplePlan(), pin='a'.repeat(64), key=splitKey(pin,p);
  assert.equal(splitKey(pin,{...p,recipients:[...p.recipients].reverse()}),key);
  assert.notEqual(splitKey('b'.repeat(64),p),key);
  assert.notEqual(splitKey(pin,samplePlan(3)),key);
  const dir=mkdtempSync(join(tmpdir(),'split-check-')), path=join(dir,key+'.json');
  try{
    reserveSplit(path,{id:'original'});
    assert.throws(()=>reserveSplit(path,{id:'another'}),/already recorded/);
    assert.equal(JSON.parse(readFileSync(path,'utf8')).id,'original');
  }finally{unlinkSync(path);rmdirSync(dir)}
});

test('Work settlement verifies the pinned job and locks its commitment across alternate proof sets',async()=>{
  const {newJob,workInput}=await import('../../apps/site/split/work.mjs');
  const genesis='a'.repeat(64), addresses=samplePlan().recipients.map(r=>r.address);
  const {job,commitment}=await newJob(genesis,'b'.repeat(64),'3',8,addresses);
  const proofs=addresses.map(who=>{
    const nonces=[];
    for(let n=0;n<100000&&nonces.length<2;n++){
      if(createHash('sha256').update(workInput(commitment,who,n)).digest()[0]===0) nonces.push(n);
    }
    assert.equal(nonces.length,2);
    return nonces;
  });
  const a=JSON.stringify({job,proofs:[proofs[0],proofs[1].slice(1)]});
  const b=JSON.stringify({job,proofs:[proofs[0].slice(1),proofs[1]]});
  await assert.rejects(verifiedRound(a,commitment,'c'.repeat(64)),/different devnet/);
  await assert.rejects(verifiedRound(a,'d'.repeat(64),genesis));
  const first=await verifiedRound(a,commitment,genesis);
  const second=await verifiedRound(b,commitment,genesis);
  const p=parseSplit(first.text), q=parseSplit(second.text);
  assert.deepEqual(p.recipients.map(x=>x.atlv),['2000000000000000000','1000000000000000000']);
  assert.notEqual(splitKey(genesis,p),splitKey(genesis,q));
  const dir=mkdtempSync(join(tmpdir(),'round-check-'));
  const lock=join(dir,'round-'+commitment+'.json'), path=join(dir,splitKey(genesis,p)+'.json');
  try{
    reserveSplit(path,first,lock);
    assert.throws(()=>reserveSplit(join(dir,splitKey(genesis,q)+'.json'),second,lock),/already recorded/);
    assert.equal(JSON.parse(readFileSync(lock,'utf8')).round.planHash,first.round.planHash);
  }finally{unlinkSync(lock);unlinkSync(path);rmdirSync(dir)}
});
