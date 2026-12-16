import assert from 'node:assert/strict';
import {Interface,ZeroAddress} from 'ethers';
import {Devnet,devKey,handle} from '../../packages/sdk/index.ts';
import {chainId,network,compileCollectible,planCollectibleDeployment} from './compile.mjs';

const [genesis,...ports] = process.argv.slice(2);
assert.match(genesis??'',/^[0-9a-f]{64}$/);
assert.ok(!/^0+$/.test(genesis));
assert.equal(ports.length,4);
assert.equal(new Set(ports).size,4);
for (const port of ports) assert.match(port,/^[1-9][0-9]{0,4}$/);
const nodes=await Promise.all(ports.map(port=>Devnet.connect('http://127.0.0.1:'+port,genesis)));
const [primary]=nodes;
const issuer=devKey(), holder=devKey(), recipient=devKey();
for (const actor of [issuer,holder,recipient]) assert.equal((await primary.sendDev(actor,{kind:'register'})).status,'success');
const deployerId=issuer.id, deployerNonce=String((await primary.account(deployerId)).nonce);
const plan=planCollectibleDeployment({network,chainId,genesis,deployerId,deployerNonce,metadata:{
  name:'Disposable TALVA Collectible',symbol:'DNC1',maxSupply:1,
  metadataDirectoryCID:'bafybeiapb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4',
}},genesis);
const created=await primary.sendDev(issuer,{kind:'evm-create',data:plan.unsigned.data,gasLimit:'8000000'});
assert.equal(created.status,'success');
assert.equal(created.contractAddress,plan.contract);
const abi=new Interface(compileCollectible().abi);
const op=(method,args)=>({kind:'evm-call',to:plan.contract,data:abi.encodeFunctionData(method,args).slice(2)});
const [holderAddress,recipientAddress]=[holder,recipient].map(actor=>handle(actor.id));
const mint=await primary.sendDev(issuer,op('mint',[holderAddress]));
assert.equal(mint.status,'success');
const transfer=await primary.sendDev(holder,op('safeTransferFrom(address,address,uint256)',[holderAddress,recipientAddress,1]));
assert.equal(transfer.status,'success');
const cap=await primary.sendDev(issuer,op('mint',[recipientAddress]));
assert.equal(cap.status,'reverted');
function verifyEvent(receipt,from,to) {
  assert.equal(receipt.logs.length,1);
  const log=receipt.logs[0];
  assert.equal(log.address,plan.contract);
  const event=abi.parseLog(log);
  assert.equal(event.name,'Transfer');
  assert.deepEqual(event.args.toArray().map((x,i)=>i<2?x.toLowerCase():x),[from,to,1n]);
}
for (const node of nodes) {
  const got=await Promise.all([created,mint,transfer,cap].map(r=>node.wait(r.txId)));
  assert.deepEqual(got.map(x=>[x.txId,x.height,x.status]),[created,mint,transfer,cap].map(x=>[x.txId,x.height,x.status]));
  verifyEvent(got[1],ZeroAddress,holderAddress);
  verifyEvent(got[2],holderAddress,recipientAddress);
  assert.equal(got[3].logs?.length??0,0);
}
const deployed=await Promise.all(nodes.map(n=>n.get('/v1/contracts/'+plan.contract)));
assert.match(deployed[0].code,/^0x[0-9a-f]+$/);
assert.equal(new Set(deployed.map(x=>x.code)).size,1);
console.log(JSON.stringify({scope:'four local validator processes on one host; disposable development data',
  genesis,collection:plan.contract,approvalFingerprint:plan.approvalFingerprint,created:{txId:created.txId,height:created.height},
  mint:{txId:mint.txId,height:mint.height},transfer:{txId:transfer.txId,height:transfer.height},cap:{txId:cap.txId,height:cap.height,status:cap.status}},null,2));
