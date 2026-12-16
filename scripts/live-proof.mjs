import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {generateKeyPairSync, sign} from 'node:crypto';
import {Devnet, devKey, parseTLV, signDev} from '../packages/sdk/index.ts';

const origins=[18545,18555,18565,18575].map(port=>'http://127.0.0.1:'+port);
const primary=await Devnet.connect(origins[0],process.env.TALVA_GENESIS);
const validators=await Promise.all(origins.map(origin=>Devnet.connect(origin,primary.genesis)));
const a=devKey(), b=devKey(), value=parseTLV('0.25');
for(const key of [a,b]){
  const r=await primary.sendDev(key,{kind:'register'});
  assert.equal(r.status,'success');
}
const before=await primary.account(b.id);
const body=await primary.prepare(a.id,{kind:'transfer',to:b.id,value});
const classical=generateKeyPairSync('ec',{namedCurve:'secp256k1'});
const classicalSig=sign('sha256',Buffer.from(body),classical.privateKey).toString('hex');
async function post(wire){
  const res=await fetch(origins[0]+'/v1/tx',{method:'POST',headers:{'Content-Type':'application/json'},body:wire,redirect:'error',signal:AbortSignal.timeout(8000)});
  const out=await res.json();
  return {http:res.status,out};
}
const bad=await post(JSON.stringify([JSON.parse(body),a.publicKey,classicalSig]));
assert(bad.http>=400&&bad.http<500,'Classical signature must be rejected at submission');
assert.equal((await primary.account(b.id)).balance,before.balance);
const wire=signDev(a,body);
const r=await primary.submit(wire);
assert.equal(r.status,'success');
const observations=await Promise.all(validators.map(v=>v.wait(r.txId)));
for(const o of observations)assert.deepEqual([o.txId,o.height,o.status],[r.txId,r.height,'success']);
const replay=await post(wire);
assert(replay.http>=400&&replay.http<500,'Already finalized envelope must not be admitted again');
await sleep(300);
const expected=(BigInt(before.balance)+BigInt(value)).toString();
const balances=await Promise.all(validators.map(v=>v.account(b.id)));
for (const account of balances) assert.equal(account.balance,expected);
console.log(JSON.stringify({network:'talva-devnet-1',genesis:primary.genesis,txId:r.txId,height:r.height,canonicalObservations:observations.length,
  transferred_atlv:value,replay_http:replay.http,classical_signature_http:bad.http,balance_atlv:expected,scope:'four cohosted local node APIs; not independent geographic finality'},null,2));
