// Explicit disposable loopback rehearsal using native ML-DSA-65 devnet transactions.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {AbiCoder,Interface,concat,id,keccak256} from 'ethers';
import {Devnet,devKey,handle} from '../../packages/sdk/index.ts';
import {buildAutomation} from './artifacts.mjs';

assert.deepEqual(process.argv.slice(2),['--disposable'],'Explicit --disposable required on a fresh local net.');
const pin=process.env.TALVA_GENESIS;
assert.match(pin??'',/^[0-9a-f]{64}$/,'Pin the digest from your own disposable initializer.');
const offset=Number(process.env.TALVA_DEVNET_OFFSET??0);
assert.ok(Number.isInteger(offset)&&offset>=0&&offset<=30000,'Invalid devnet test offset');
const nodes=await Promise.all([18545,18555,18565,18575].map(n=>Devnet.connect('http://127.0.0.1:'+(n+offset),pin)));
const [client]=nodes;
const artifacts=buildAutomation();
const TLV=10n**18n;
const people=Array.from({length:13},()=>devKey());
const [owner,recipient,executor,observer,...council]=people;
const h=person=>handle(person.id);
const history=[];
const balance=async key=>BigInt((await client.account(key.id)).balance);
const getContract=(node,to)=>node.get('/v1/contracts/'+to);
async function send(key,op,reason){
  const r=await client.sendDev(key,op);
  assert.equal(r.status,reason?'reverted':'success','Unexpected status '+r.txId+' '+r.output?.slice(0,10));
  assert.equal(r.to,op.to??'');
  assert.equal(r.value,op.value??'0');
  assert.equal(r.payer,key.id);
  assert.equal(r.sender,key.id);
  assert.ok(BigInt(r.fee)>0n&&BigInt(r.fee)===BigInt(r.gasUsed)&&BigInt(r.fee)<=5000000n);
  history.push(r);
  return r;
}
async function deploy(name,args=[],value=0n){
  const {abi,bytecode}=artifacts[name],iface=new Interface(abi);
  const data=concat(['0x'+bytecode,iface.encodeDeploy(args)]).slice(2);
  const receipt=await send(owner,{kind:'evm-create',value:String(value),data});
  const to=receipt.contractAddress;
  assert.match(to,/^0x[0-9a-f]{40}$/);
  const instance=await getContract(client,to);
  assert.equal(instance.code,receipt.output);
  assert.equal(instance.balance,String(value));
  const call=async (key,method,args=[],amount=0n,reason)=>{
    const r=await send(key,{kind:'evm-call',value:String(amount),to,
      data:iface.encodeFunctionData(method,args).slice(2)},reason);
    if(reason){
      assert.equal(iface.parseError(r.output)?.name,reason);
      assert.equal(r.logs?.length??0,0);
    }
    return r;
  };
  const read=async (method,...args)=>{
    const r=await call(observer,method,args);
    const decoded=iface.decodeFunctionResult(method,r.output);
    return decoded.length===1?decoded[0]:decoded;
  };
  const event=(r,name)=>{
    assert.ok(r.logs.every(log=>log.address===to));
    const matching=r.logs.map(log=>iface.parseLog(log)).filter(log=>log.name===name);
    assert.equal(matching.length,1,name);
    return matching[0].args;
  };
  return {to,call,read,event,receipt,iface};
}
async function advance(height){
  const deadline=Date.now()+60000;
  while((await client.status()).height<height){
    assert.ok(Date.now()<deadline,'Disposable development height stalled');
    await pause(300);
  }
}

for(const key of people)await send(key,{kind:'register'});
const expectedRecipient=await balance(recipient);
const dao=await deploy('TalvaDAO',[council.map(h),3n*TLV],5n*TLV);
assert.equal(dao.event(dao.receipt,'Opened').principal,5n*TLV);
const brief=id('Local Talva DAO test payment 01');
const proposed=await dao.call(council[0],'propose',[h(recipient),2n*TLV,brief]);
const p=dao.event(proposed,'Proposed');
const proposalId=keccak256(AbiCoder.defaultAbiCoder().encode(
  ['string','uint256','address','address','address','uint256','bytes32','uint256'],
  ['TALVA/treasury/1',771811,dao.to,h(council[0]),h(recipient),2n*TLV,brief,p.voteEnd]));
assert.equal(p.id,proposalId);
assert.equal(proposed.output,proposalId);
assert.equal(p.executionStart-p.voteEnd,604800n);
assert.equal(p.executionEnd-p.executionStart,172800n);
for(const [i,key] of council.slice(0,5).entries()){
  const receipt=await dao.call(key,'vote',[proposalId,true]);
  const event=dao.event(receipt,'Voted');
  assert.equal(event.id,proposalId);
  assert.equal(event.voter.toLowerCase(),h(key));
  assert.equal(event.approve,true);
  if(i===4)assert.equal(dao.event(receipt,'Reserved').amount,2n*TLV);
}
await dao.call(council[0],'vote',[proposalId,true],0n,'AlreadyVoted');
const early=await dao.call(observer,'execute',[proposalId],0n,'WrongPhase');
assert.equal((await dao.read('proposals',proposalId)).yes,5n);
assert.equal(await dao.read('reserved'),2n*TLV);
assert.equal(await dao.read('available'),3n*TLV);
assert.equal(await dao.read('disbursed'),0n);
assert.equal(await balance(recipient),expectedRecipient);

const intent=await deploy('TalvaIntent');
const start=(await client.status()).height+5,interval=12,expiry=start+3*interval;
const terms=[1,h(executor),h(recipient),TLV,start,interval,expiry];
const opened=await intent.call(owner,'open',terms,3n*TLV);
assert.equal(intent.event(opened,'Scheduled').funded,3n*TLV);
assert.equal((await getContract(client,intent.to)).balance,String(3n*TLV));
await advance(start);
const first=await intent.call(executor,'execute',[h(owner),1,0]);
assert.equal(intent.event(first,'Paid').remaining,2n*TLV);
assert.equal(await balance(recipient),expectedRecipient+TLV);
await intent.call(executor,'execute',[h(owner),1,0],0n,'WrongSlot');
await advance(start+interval);
const second=await intent.call(executor,'execute',[h(owner),1,1]);
assert.equal(intent.event(second,'Paid').remaining,TLV);
const revoked=await intent.call(owner,'revoke',[1]);
assert.equal(intent.event(revoked,'Closed').refund,TLV);
await intent.call(executor,'execute',[h(owner),1,2],0n,'Inactive');
assert.equal((await intent.read('schedules',h(owner),1)).closed,true);
assert.equal(await intent.read('totalLocked'),0n);
assert.equal(new Set(history.map(r=>r.txId)).size,history.length);

async function snapshot(node){
  const accounts=await Promise.all(people.map(key=>node.account(key.id)));
  for(const account of accounts){
    const sent=history.filter(r=>r.sender===account.id);
    const fees=sent.reduce((total,r)=>total+BigInt(r.fee),0n);
    const delta=account.id===owner.id?-7n*TLV:account.id===recipient.id?2n*TLV:0n;
    assert.equal(BigInt(account.balance)+fees,100n*TLV+delta);
    assert.equal(BigInt(account.nonce),BigInt(sent.length));
  }
  const treasury=await getContract(node,dao.to),schedule=await getContract(node,intent.to);
  assert.equal(treasury.balance,String(5n*TLV));
  assert.equal(schedule.balance,'0');
  return {accounts,treasury,schedule};
}
const before=await snapshot(client);
await Promise.all(nodes.map(async node=>{
  for(const r of history)assert.deepEqual(await node.wait(r.txId),r);
  assert.deepEqual(await snapshot(node),before);
}));
console.log(JSON.stringify({
  profile:'Four co-hosted disposable validators. DAO payout remains time locked.',
  verifiedNodes:nodes.length,receipts:history.length,reverts:history.filter(r=>r.status==='reverted').length,
  finalHeight:history.at(-1).height,totalFeeAtlv:String(history.reduce((n,r)=>n+BigInt(r.fee),0n)),
  dao:{proposalId,yes:5,reservedTLV:'2',availableTLV:'3',disbursedTLV:'0',earlyRefusal:early.txId},
  intent:{paidTLV:'2',returnedTLV:'1',first:first.txId,second:second.txId,revoked:revoked.txId}
},null,2));
