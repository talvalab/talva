// An opt-in end-to-end rehearsal on four disposable local Talva processes only.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {Devnet,devKey,handle} from '../../packages/sdk/index.ts';
import {rehearse} from './rehearsal.mjs';

assert.deepEqual(process.argv.slice(2),['--disposable'],'Use --disposable on a fresh local devnet only.');
const pin=process.env.TALVA_GENESIS;
assert.match(pin??'',/^[0-9a-f]{64}$/,'Pin the genesis hash printed by your disposable initializer.');
const nodes=await Promise.all([18545,18555,18565,18575].map(n=>Devnet.connect('http://127.0.0.1:'+n,pin)));
const [client,...observers]=nodes;
const keys=Array.from({length:5},()=>devKey());
const handles=keys.map(k=>handle(k.id));
const receipts=[],fees=new Map(),users=new Map();
for(const [i,k] of keys.entries()){
  const receipt=await client.sendDev(k,{kind:'register'});
  assert.equal(receipt.status,'success');
  receipts.push(receipt);
  users.set(handles[i],k);
  fees.set(handles[i],0n);
}
async function execute({from,to,data,value}){
  const op={kind:to?'evm-call':'evm-create',value:String(value),data:data.slice(2)};
  if(to)op.to=to;
  const r=await client.sendDev(users.get(from),op);
  assert.equal(r.to,to??'');
  assert.equal(r.value,op.value);
  assert.ok(BigInt(r.fee)>0n&&BigInt(r.fee)===BigInt(r.gasUsed)&&BigInt(r.fee)<=5000000n);
  fees.set(from,fees.get(from)+BigInt(r.fee));
  receipts.push(r);
  return r;
}
const contract=(node,to)=>node.get('/v1/contracts/'+to);
// Add back separately recorded fees for comparison to the gas-free EVM fixture.
async function balance(h){
  const key=users.get(h);
  if(key)return BigInt((await client.account(key.id)).balance)+fees.get(h);
  return BigInt((await contract(client,h)).balance);
}
async function advance(height){
  const until=Date.now()+60000;
  while((await client.status()).height<height){
    assert.ok(Date.now()<until,'Local height did not advance');
    await pause(250);
  }
}
const result=await rehearse({execute,handles,balance,advance,code:async h=>(await contract(client,h)).code});
assert.equal(new Set(receipts.map(r=>r.txId)).size,receipts.length);
const snapshot=async node=>{
  const accounts=await Promise.all(keys.map(k=>node.account(k.id)));
  const programs=await Promise.all(Object.values(result.contracts).map(h=>contract(node,h)));
  for(const [i,account] of accounts.entries()){
    const count=receipts.filter(r=>r.sender===keys[i].id).length;
    assert.equal(BigInt(account.nonce),BigInt(count));
  }
  for(const p of programs)assert.equal(p.balance,'0');
  return {accounts,programs};
};
const baseline=await snapshot(client);
await Promise.all(observers.map(async node=>{
  for(const r of receipts)assert.deepEqual(await node.wait(r.txId),r,'Receipt differs on another validator');
  assert.deepEqual(await snapshot(node),baseline,'Final account or contract data differs');
}));
console.log(JSON.stringify({network:'talva-devnet-1',profile:'four local processes',verifiedNodes:nodes.length,
  receipts:receipts.length,reverts:receipts.filter(r=>r.status==='reverted').length,
  finalHeight:receipts.at(-1).height,totalFeeAtlv:String(receipts.reduce((n,r)=>n+BigInt(r.fee),0n)),
  ...result},null,2));
