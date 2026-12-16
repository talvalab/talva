// Disposable four-validator TALVA devnet only. Keep all endpoints on loopback.
import assert from 'node:assert/strict';
import { getCreateAddress, id, Interface, ZeroAddress } from 'ethers';
import { Devnet, devKey, handle } from '../../packages/sdk/index.ts';
import { compileTalvaPass, expectedTalvaPassRuntime } from './compile.mjs';

const [genesis,...ports]=process.argv.slice(2);
assert.match(genesis??'',/^[0-9a-f]{64}$/);
assert.ok(!/^0+$/.test(genesis));
assert.equal(ports.length,4);
assert.equal(new Set(ports).size,4);
for(const port of ports) assert.match(port,/^[1-9][0-9]{0,4}$/);
const nodes=await Promise.all(ports.map(port=>Devnet.connect('http://127.0.0.1:'+port,genesis)));
const [node]=nodes;
const keys=Array.from({length:4},devKey);
const [issuer,owner,guest,buyer]=keys;
for(const key of keys) assert.equal((await node.sendDev(key,{kind:'register'})).status,'success');

const artifact=compileTalvaPass(), abi=new Interface(artifact.abi);
const expectedAddress=getCreateAddress({from:handle(issuer.id),nonce:BigInt((await node.account(issuer.id)).nonce)}).toLowerCase();
const deployment=await node.sendDev(issuer,{kind:'evm-create',data:artifact.bytecode,gasLimit:'8000000'});
assert.equal(deployment.status,'success');
assert.equal(deployment.contractAddress,expectedAddress);
const token=1n, item=id('TALVA/pass/devnet/fixture'), app=id('TALVA/pass/devnet/tournament'),
  otherApp=id('TALVA/pass/devnet/unrelated-app'), action=id('enter'), otherAction=id('transfer');
const recorded=[['deploy',deployment]];
const expectedEvents=new Map();
async function evm(label, actor, method, args, events, status='success'){
  const receipt=await node.sendDev(actor,{kind:'evm-call',to:expectedAddress,
    data:abi.encodeFunctionData(method,args).slice(2),gasLimit:'900000'});
  assert.equal(receipt.status,status,label);
  recorded.push([label,receipt]);
  expectedEvents.set(label,events);
  return receipt;
}
const transfer=(from,to)=>['Transfer',[from,to,token]];
const ownerAddr=handle(owner.id), guestAddr=handle(guest.id), buyerAddr=handle(buyer.id);
const revoke=['UseRevoked',[token,guestAddr]];
const mint=await evm('mint',issuer,'mint',[ownerAddr,item],[
  transfer(ZeroAddress,ownerAddr),['ItemMinted',[token,item]],
]);
assert.ok(mint.height>deployment.height);

async function grant(label, delta){
  const through=BigInt((await node.status()).height+delta);
  const receipt=await evm(label,owner,'grantUse',[token,guestAddr,app,action,through],[
    ['UseGranted',[token,guestAddr,app,action,through]],
  ]);
  assert.ok(receipt.height<through);
  return through;
}
async function exercise(label,actor,scope,verb,status){
  const challenge=id('TALVA/pass/devnet/challenge/'+label);
  return evm(label,actor,'exerciseUse',[token,scope,verb,challenge],
    status==='success'?[['UseExercised',[token,handle(actor.id),scope,verb,challenge]]]:[],status);
}
await grant('grant',90);
await exercise('exercise',guest,app,action,'success');
await exercise('different-app',guest,otherApp,action,'reverted');
await exercise('different-action',guest,app,otherAction,'reverted');
await exercise('different-wallet',buyer,app,action,'reverted');
await evm('revoke',owner,'revokeUse',[token],[revoke]);
await exercise('after-revoke',guest,app,action,'reverted');

const through=await grant('short-grant',5);
const deadline=Date.now()+20_000;
while(BigInt((await node.status()).height)<=through){
  if(Date.now()>deadline) throw Error('Timed out waiting for grant expiry');
  await new Promise(resolve=>setTimeout(resolve,175));
}
const expired=await exercise('after-expiry',guest,app,action,'reverted');
assert.ok(expired.height>through);
await evm('replace',owner,'grantUse',[token,guestAddr,app,action,through+100n],[
  revoke,['UseGranted',[token,guestAddr,app,action,through+100n]],
]);
await evm('ownership-transfer',owner,'transfer',[buyerAddr,token],[revoke,transfer(ownerAddr,buyerAddr)]);
await exercise('after-transfer',guest,app,action,'reverted');

function receiptEvents(receipt){
  return (receipt.logs??[]).map(log=>{
    assert.equal(log.address,expectedAddress);
    const event=abi.parseLog(log);
    return [event.name,event.args.toArray().map(value=>typeof value==='string'?value.toLowerCase():value)];
  });
}
const runtimes=await Promise.all(nodes.map(async validator=>{
  for(const [label,original] of recorded){
    const observed=await validator.wait(original.txId);
    assert.deepEqual([observed.txId,observed.height,observed.sender,observed.status,observed.kind],
      [original.txId,original.height,original.sender,original.status,original.kind],label);
    if(expectedEvents.has(label)) assert.deepEqual(receiptEvents(observed),expectedEvents.get(label),label);
  }
  return (await validator.get('/v1/contracts/'+expectedAddress)).code;
}));
assert.equal(runtimes[0],expectedTalvaPassRuntime(handle(issuer.id)));
assert.equal(new Set(runtimes).size,1);
console.log(JSON.stringify({scope:'four loopback validator processes, one host, disposable test identities only',
  genesis,contract:expectedAddress,verifications:recorded.map(([label,{txId,height,status}])=>({label,txId,height,status}))},
null,2));
