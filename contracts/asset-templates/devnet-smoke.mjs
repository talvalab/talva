import assert from 'node:assert/strict';
import {Interface,ZeroAddress} from 'ethers';
import {Devnet,devKey,decode,handle,signDev} from '../../packages/sdk/index.ts';
import {compileFixedSupply} from './compile.mjs';
import {planDeployment} from './plan.mjs';

const [genesis,...ports] = process.argv.slice(2);
assert.match(genesis??'',/^[0-9a-f]{64}$/);
assert.ok(!/^0+$/.test(genesis));
assert.equal(new Set(ports).size,4);
assert.equal(ports.length,4);
for (const p of ports) assert.match(p,/^[1-9][0-9]{0,4}$/);
const nodes = await Promise.all(ports.map(p=>Devnet.connect('http://127.0.0.1:'+p,genesis)));
const [primary] = nodes;
const issuer=devKey(), treasury=devKey(), receiver=devKey();
for (const actor of [issuer,treasury,receiver]) {
  assert.equal((await primary.sendDev(actor,{kind:'register'})).status,'success');
}
const supply=9000000n, amount=1250000n;
const request={network:'talva-devnet-1',chainId:771811,genesis,deployerId:issuer.id,
  deployerNonce:String((await primary.account(issuer.id)).nonce),recipientId:treasury.id,
  metadata:{name:'Disposable Token Fixture',symbol:'DTF',decimals:6,supplyBaseUnits:String(supply)}};
const plan=planDeployment(request,genesis);
const op={kind:'evm-create',data:plan.unsigned.data,gasLimit:'8000000'};
const wireBody=await primary.prepare(issuer.id,op);
const prepared=decode(wireBody);
assert.equal(prepared[4],genesis);
assert.equal(prepared[5],'evm-create');
assert.equal(prepared[6],issuer.id);
assert.equal(prepared[10],plan.unsigned.nonce);
assert.deepEqual(prepared.slice(12,15),[plan.unsigned.to,plan.unsigned.value,plan.unsigned.data]);
const created=await primary.submit(signDev(issuer,wireBody));
assert.equal(created.status,'success');
assert.equal(created.contractAddress,plan.token);
const abi=new Interface(compileFixedSupply().abi);
const call=amount=>primary.sendDev(treasury,{kind:'evm-call',to:plan.token,
  data:abi.encodeFunctionData('transfer',[handle(receiver.id),amount]).slice(2)});
const transfer=await call(amount);
assert.equal(transfer.status,'success');
const denied=await call(supply);
assert.equal(denied.status,'reverted');
const issued=[ZeroAddress,handle(treasury.id),supply];
const moved=[handle(treasury.id),handle(receiver.id),amount];
function verifyEvent(r,expected){
  assert.equal(r.logs.length,1);
  const [log]=r.logs;
  assert.equal(log.address,plan.token);
  const decoded=abi.parseLog(log);
  assert.equal(decoded.name,'Transfer');
  assert.deepEqual(decoded.args.toArray().map((x,i)=>i<2 ? x.toLowerCase() : x),expected);
}
for (const node of nodes) {
  const got=await Promise.all([created,transfer,denied].map(r=>node.wait(r.txId)));
  assert.deepEqual(got.map(x=>[x.txId,x.height,x.status]),[created,transfer,denied].map(x=>[x.txId,x.height,x.status]));
  verifyEvent(got[0],issued);
  verifyEvent(got[1],moved);
  assert.equal(got[2].logs?.length??0,0);
}
const contracts=await Promise.all(nodes.map(n=>n.get('/v1/contracts/'+plan.token)));
assert.match(contracts[0].code,/^0x[0-9a-f]+$/);
assert.equal(new Set(contracts.map(x=>x.code)).size,1);
console.log(JSON.stringify({scope:'four local validator processes on one host; disposable development data',
  genesis,token:plan.token,approvalFingerprint:plan.approvalFingerprint,
  creation:{txId:created.txId,height:created.height,issuedBaseUnits:String(supply)},
  transfer:{txId:transfer.txId,height:transfer.height,transferredBaseUnits:String(amount)},
  overBalanceTransfer:{txId:denied.txId,height:denied.height,status:'reverted',logs:0}},null,2));
