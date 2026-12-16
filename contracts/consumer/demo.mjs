// Opt-in smoke using only a disposable local devnet and freshly generated fixture keys.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {Interface,concat} from 'ethers';
import {Devnet,devKey,handle} from '../../packages/sdk/index.ts';
import {buildConsumer} from './artifacts.mjs';

const pin=process.env.TALVA_GENESIS;
assert.match(pin??'',/^[a-f0-9]{64}$/,'Set the trusted pin from a new disposable four-validator devnet.');
assert.equal(process.argv[2],'--disposable','Explicit --disposable required; this consumes five devnet grants.');
const ports=[18545,18555,18565,18575];
const nodes=await Promise.all(ports.map(port=>Devnet.connect('http://127.0.0.1:'+port,pin)));
const [client]=nodes;
const [sender,payout,actor,cold,caller]=Array.from({length:5},()=>devKey());
const program=buildConsumer();
const bal=async key=>BigInt((await client.account(key.id)).balance);
for(const key of [sender,payout,actor,cold,caller]) assert.equal((await client.sendDev(key,{kind:'register'})).status,'success');
const deploy=async (name,args=[],value='0')=>{
  const artifact=program[name], abi=new Interface(artifact.abi);
  const data=concat(['0x'+artifact.bytecode,abi.encodeDeploy(args)]).slice(2);
  const r=await client.sendDev(sender,{kind:'evm-create',value,data});
  assert.equal(r.status,'success'); assert.match(r.contractAddress,/^0x[0-9a-f]{40}$/);
  return {abi,r,to:r.contractAddress};
};
const call=(instance,key,method,args=[],value='0')=>client.sendDev(key,{
  kind:'evm-call',to:instance.to,data:instance.abi.encodeFunctionData(method,args).slice(2),value
});
const locked=async instance=>(await client.get('/v1/contracts/'+instance.to)).balance;
const amount=10n**17n, delay=12;
const terms=[handle(payout.id),handle(actor.id),handle(cold.id),delay];
const beforeCold=await bal(cold), beforePayout=await bal(payout);
const active=await deploy('SafeSend',terms,String(amount));
assert.equal(await locked(active),String(amount));
assert.equal((await call(active,caller,'settle')).status,'reverted');
assert.equal((await call(active,sender,'returnToCold')).status,'reverted');
const returned=await call(active,actor,'returnToCold');
assert.equal(returned.status,'success');
assert.ok(returned.height<active.r.height+delay);
assert.equal(await locked(active),'0');
assert.equal(await bal(cold),beforeCold+amount);
assert.equal(await bal(payout),beforePayout);

const later=await deploy('SafeSend',terms,String(amount));
const until=later.r.height+delay;
const tick=Date.now()+90000;
while((await client.status()).height<until){
  assert.ok(Date.now()<tick,'Devnet did not reach maturity in the allotted time.');
  await pause(400);
}
assert.equal((await call(later,actor,'returnToCold')).status,'reverted');
const settled=await call(later,caller,'settle');
assert.equal(settled.status,'success');
assert.ok(settled.height>=until);
assert.equal((await call(later,caller,'settle')).status,'reverted');
assert.equal(await locked(later),'0');
assert.equal(await bal(payout),beforePayout+amount);

const split=await deploy('SplitPay');
const payBefore=await bal(payout), coldBefore=await bal(cold);
const a=2n*amount,b=3n*amount;
const duplicate=await call(split,sender,'split',[[handle(payout.id),handle(payout.id)],[a,b]],String(a+b));
assert.equal(duplicate.status,'reverted');
assert.equal(await bal(payout),payBefore);
assert.equal(await bal(cold),coldBefore);
const paid=await call(split,sender,'split',[[handle(payout.id),handle(cold.id)],[a,b]],String(a+b));
assert.equal(paid.status,'success');
const balanceCheck=await Promise.all(nodes.map(async node=>{
  const rs=await Promise.all([returned,settled,paid].map(r=>node.wait(r.txId)));
  assert.deepEqual(rs.map(r=>[r.txId,r.status,r.height]),[returned,settled,paid].map(r=>[r.txId,r.status,r.height]));
  const [p,q,contract]=await Promise.all([node.account(payout.id),node.account(cold.id),node.get('/v1/contracts/'+split.to)]);
  assert.equal(BigInt(p.balance),payBefore+a);
  assert.equal(BigInt(q.balance),coldBefore+b);
  assert.equal(contract.balance,'0');
  return true;
}));
console.log(JSON.stringify({profile:'four-local-validator-processes',verifiedNodes:balanceCheck.length,
  safeSend:{returned:returned.txId,settled:settled.txId,unlockHeight:until,settledAt:settled.height},
  splitPay:{rejectedDuplicate:duplicate.txId,paid:paid.txId,firstCredit:String(a),secondCredit:String(b),locked:'0'}},null,2));
