import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AbiCoder,id,keccak256,ZeroHash} from 'ethers';
import {sandbox,council,sponsor,payee,executor,relayer,partner,other,startBalance}
  from '../automation/sandbox.mjs';

const DAY=86400, voteEnd=100+2*DAY, unlock=voteEnd+7*DAY, cutoff=unlock+2*DAY, end=100+90*DAY;
const [first,second]=council;
const unregistered='0x1234567812345678123456781234567812345678';
const reserved='0x'+'101'.padStart(40,'0');
const brief=id('test grant 01');
const setupDAO=f=>f.deploy('TalvaDAO',[council,600],1000n);
const propose=async (d,who=first,amount=400,recipient=payee,digest=brief)=>
  (await d.call(who,'propose',[recipient,amount,digest])).result[0];
const approve=async (d,p,count=5)=>{
  for(const voter of council.slice(0,count))await d.call(voter,'vote',[p,true]);
};
const budget=async (d,available,held,paid)=>{
  assert.equal(await d.read('available'),BigInt(available));
  assert.equal(await d.read('reserved'),BigInt(held));
  assert.equal(await d.read('disbursed'),BigInt(paid));
  assert.equal(await d.balance(),BigInt(available+held));
  if(!await d.read('closed'))assert.equal(await d.read('principal'),BigInt(available+held+paid));
};

test('DAO and Intent require the devnet chain, a plain PQ origin and the identity registry',async()=>{
  for(const [opts,err] of [[{chainId:1},'WrongChain'],[{registry:false},'NotPlainPQAccount'],[{},'NotPlainPQAccount']]){
    const f=await sandbox(opts);
    if(!Object.keys(opts).length)f.accounts.delete(sponsor);
    await f.deploy('TalvaDAO',[council,100],1000n,err);
    await f.deploy('TalvaIntent',[],0n,err);
    assert.equal(await f.balance(sponsor),startBalance);
  }
});

test('DAO separates its fixed nine members from the sponsor and rejects bad funding',async()=>{
  const f=await sandbox();
  for(const [last,reason] of [[first,'InvalidTerms'],[sponsor,'InvalidTerms'],[unregistered,'NotPlainPQAccount'],
    [reserved,'NotPlainPQAccount']])
    await f.deploy('TalvaDAO',[[...council.slice(0,8),last],500],1000n,reason);
  for(const [cap,value] of [[0,100n],[101,100n],[1,0n]])
    await f.deploy('TalvaDAO',[council,cap],value,'InvalidTerms');
  await f.markAsContract(council[8]);
  await f.deploy('TalvaDAO',[council,10],100n,'NotPlainPQAccount');
  assert.equal(await f.balance(sponsor),startBalance);
});

test('DAO proposal IDs bind terms to a deployment and replayed briefs are refused',async()=>{
  const f=await sandbox(),d=await setupDAO(f),sibling=await setupDAO(f);
  const result=await d.call(first,'propose',[payee,400,brief]);
  const [p]=result.result;
  const encoded=AbiCoder.defaultAbiCoder().encode(
    ['string','uint256','address','address','address','uint256','bytes32','uint256'],
    ['TALVA/treasury/1',771811,d.to,first,payee,400,brief,voteEnd]);
  assert.equal(p,keccak256(encoded));
  assert.equal(result.events[0].args.executionStart,BigInt(unlock));
  assert.equal(result.events[0].args.executionEnd,BigInt(cutoff));
  assert.notEqual(await propose(sibling),p);
  await sibling.call(first,'vote',[p,true],0n,'WrongPhase');
  await d.call(second,'propose',[partner,100,brief],0n,'InvalidTerms');
  await d.call(first,'propose',[partner,100,id('new')],0n,'WrongPhase');
  await d.call(second,'cancel',[p],0n,'WrongPhase');
  await d.call(first,'cancel',[p]);
  await d.call(first,'vote',[p,true],0n,'WrongPhase');
  await d.call(second,'propose',[partner,100,brief],0n,'InvalidTerms');
  f.advance(voteEnd);
  await propose(d,first,100,partner,id('new'));
  await budget(d,1000,0,0);
});

test('DAO bounds proposals, bars insider payouts and applies the same membership rule on every vote',async()=>{
  const f=await sandbox(),d=await setupDAO(f);
  for(const proposedBy of [sponsor,payee,other])
    await d.call(proposedBy,'propose',[payee,10,brief],0n,'NotMember');
  for(const [to,n,digest] of [[sponsor,10,brief],[second,10,brief],[payee,601,brief],
    [payee,0,brief],[payee,10,ZeroHash]])
    await d.call(first,'propose',[to,n,digest],0n,'InvalidTerms');
  for(const to of [reserved,unregistered])
    await d.call(first,'propose',[to,1,brief],0n,'NotPlainPQAccount');
  const p=await propose(d);
  for(const who of [sponsor,payee,relayer])await d.call(who,'vote',[p,true],0n,'NotMember');
  await d.call(first,'vote',[p,false]);
  await d.call(first,'vote',[p,true],0n,'AlreadyVoted');
  await d.call(first,'cancel',[p],0n,'WrongPhase');
  f.accounts.delete(second);
  await d.call(second,'vote',[p,true],0n,'NotPlainPQAccount');
  assert.equal((await d.read('proposals',p)).no,1n);
  await budget(d,1000,0,0);
});

test('DAO pays the exact approved grant once at maturity and returns the residue only after the term',async()=>{
  const f=await sandbox(),d=await setupDAO(f),p=await propose(d);
  await approve(d,p,4);
  await budget(d,1000,0,0);
  f.advance(voteEnd-1);
  const {events}=await d.call(council[4],'vote',[p,true]);
  assert.equal(events[0].name,'Reserved');
  assert.equal(events[0].args.amount,400n);
  for(const voter of council.slice(5))await d.call(voter,'vote',[p,true]);
  await budget(d,600,400,0);
  f.advance(voteEnd);
  await d.call(relayer,'execute',[p],0n,'WrongPhase');
  f.advance(unlock-1);
  await d.call(relayer,'execute',[p],0n,'WrongPhase');
  f.advance(unlock);
  f.accounts.delete(payee);
  await d.call(relayer,'execute',[p],0n,'NotPlainPQAccount');
  await budget(d,600,400,0);
  f.accounts.add(payee);
  await d.call(unregistered,'execute',[p],0n,'NotPlainPQAccount');
  const paid=await d.call(relayer,'execute',[p]);
  assert.equal(paid.events[0].args.recipient.toLowerCase(),payee);
  await d.call(relayer,'execute',[p],0n,'WrongPhase');
  await budget(d,600,0,400);
  assert.equal(await f.balance(payee),startBalance+400n);
  assert.equal(await f.balance(relayer),startBalance);
  f.advance(end-1);
  await d.call(sponsor,'close',[],0n,'WrongPhase');
  f.advance(end);
  await d.call(other,'close');
  await d.call(other,'close',[],0n,'WrongPhase');
  await budget(d,0,0,400);
  assert.equal(await f.balance(sponsor),startBalance-400n);
});

test('DAO four affirmative ballots never authorize funds, even if nobody votes against',async()=>{
  const f=await sandbox(),d=await setupDAO(f),p=await propose(d);
  await approve(d,p,4);
  f.advance(voteEnd);
  await d.call(council[4],'vote',[p,true],0n,'WrongPhase');
  f.advance(unlock);
  await d.call(payee,'execute',[p],0n,'WrongPhase');
  await budget(d,1000,0,0);
});

test('DAO collisions cannot overcommit an escrow and an expired reservation releases once',async()=>{
  const f=await sandbox(),d=await setupDAO(f),p=await propose(d,first,600);
  const q=await propose(d,second,500,partner,id('test grant 02'));
  await approve(d,p);
  await approve(d,q,4);
  await d.call(council[4],'vote',[q,true],0n,'InsufficientAvailable');
  assert.equal(await d.read('voted',q,council[4]),false);
  assert.equal((await d.read('proposals',q)).yes,4n);
  await budget(d,400,600,0);
  f.advance(cutoff-1);
  await d.call(other,'releaseExpired',[p],0n,'WrongPhase');
  f.advance(cutoff);
  await d.call(payee,'execute',[p],0n,'WrongPhase');
  await d.call(other,'releaseExpired',[p]);
  await d.call(other,'releaseExpired',[p],0n,'WrongPhase');
  await budget(d,1000,0,0);
});

test('DAO forbids proposals running past closure and closes even with an unreleased reservation',async()=>{
  const f=await sandbox(),d=await setupDAO(f);
  f.advance(end-11*DAY);
  const p=await propose(d,first,600);
  await approve(d,p);
  f.advance(end-11*DAY+1);
  await d.call(second,'propose',[partner,100,id('late')],0n,'WrongPhase');
  f.advance(end);
  await d.call(sponsor,'close');
  await d.call(other,'releaseExpired',[p],0n,'WrongPhase');
  await d.call(other,'execute',[p],0n,'WrongPhase');
  assert.equal(await f.balance(sponsor),startBalance);
  await budget(d,0,0,0);
});
