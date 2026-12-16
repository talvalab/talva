import assert from 'node:assert/strict';
import test from 'node:test';
import {createLab,quoteFee} from '../bridge-lab/lab.mjs';

const lock=(lab,units='1000000')=>lab.submit(lab.prepare('lock','alice','bob',units,quoteFee('lock',units)));
const burn=(lab,units='1000000')=>lab.submit(lab.prepare('burn','bob','alice',units,'0'));
function change(wire,fn){
  const packet=JSON.parse(wire);
  fn(packet);
  return JSON.stringify(packet);
}
function mintProof(lab,amount){
  const tx=lock(lab,amount);
  lab.advance('source',2);
  return lab.attest('lock',tx);
}
function balanced(lab){
  const s=lab.snapshot();
  assert.equal(BigInt(s.supply),BigInt(s.fees)+BigInt(s.locked)+BigInt(s.source.balances.alice)+BigInt(s.source.balances.bob));
  assert.equal(BigInt(s.locked),BigInt(s.pendingRelease)+BigInt(s.pendingMint)+BigInt(s.wrapped));
  assert.equal(BigInt(s.wrapped),BigInt(s.destination.balances.alice)+BigInt(s.destination.balances.bob));
  return s;
}
function fails(lab,action,reason){
  const before=balanced(lab);
  assert.throws(action,reason);
  assert.deepEqual(balanced(lab),before,'Failed operation changed state');
}

test('Lab pins a disabled, offline-only route and cannot import balances or keys',()=>{
  const lab=createLab();
  const view=lab.snapshot();
  assert.equal(view.mode,'isolated-accounting-simulation');
  assert.equal(view.executionAvailable,false);
  assert.equal(view.independentVerification,false);
  assert.equal(view.routeIdentity,'e66d7feae3183f6adc8e30581813737d4380d6ac16606559f4537deb26f5d2a8');
  assert.equal(view.decimals,6);
  view.destination.balances.bob='1000';
  assert.equal(lab.snapshot().destination.balances.bob,'0');
  assert.equal(Object.hasOwn(lab,'activate'),false);
});

test('Lab locks, mints and redeems partially in either order with conserved pending amounts',()=>{
  const lab=createLab();
  const tx=lock(lab);
  assert.equal(balanced(lab).pendingMint,'1000000');
  assert.equal(balanced(lab).wrapped,'0');
  lab.advance('source',2);
  const proof=lab.attest('lock',tx);
  assert.deepEqual(lab.consume('lock',proof),{action:'mint',payee:'bob',units:'1000000'});
  const first=burn(lab,'600000'),second=burn(lab,'1');
  assert.equal(balanced(lab).pendingRelease,'600001');
  lab.advance('destination',8);
  lab.consume('burn',lab.attest('burn',second));
  assert.equal(balanced(lab).pendingRelease,'600000');
  const release=lab.attest('burn',first);
  lab.consume('burn',release);
  const s=balanced(lab);
  assert.equal(s.locked,'399999');
  assert.equal(s.wrapped,'399999');
  assert.equal(s.fees,'2500');
  assert.equal(s.source.balances.alice,'99597501');
  fails(lab,()=>lab.consume('burn',release),/already consumed/);
  lab.advance('destination',1);
  fails(lab,()=>lab.consume('burn',lab.attest('burn',first)),/already consumed/);
  lab.advance('source',1);
  fails(lab,()=>lab.consume('lock',lab.attest('lock',tx)),/already consumed/);
});

test('Lab checks canonical integer amounts, separate fees, limits and unfunded burn attempts',()=>{
  const lab=createLab();
  for(const bad of ['','0','+1','01','1.1','1e2',' 2','1000001','99999999999',1,12n,null])
    assert.throws(()=>quoteFee('lock',bad));
  for(const [n,fee] of [['1','1'],['400','1'],['401','2'],['1000000','2500']])
    assert.equal(quoteFee('lock',n),fee);
  fails(lab,()=>lab.prepare('lock','alice','bob','401','1'),/fee/);
  fails(lab,()=>lab.prepare('burn','bob','alice','401','1'),/fee/);
  fails(lab,()=>lab.prepare('lock','alice','carol','401','2'),/unknown/);
  fails(lab,()=>lab.prepare('mint','alice','bob','401','2'),/direction/);
  fails(lab,()=>burn(lab),/insufficient/);
  fails(lab,()=>lab.submit(lab.prepare('lock','bob','alice','1','1')),/insufficient/);
});

test('Lab requires a current nonce and signed destination, amount, expiry, session and deployment pins',()=>{
  const lab=createLab(),other=createLab();
  const wire=lab.prepare('lock','alice','bob','800','2');
  for(const edit of [
    ([b])=>b.kind='burn',([b])=>b.from.asset=b.to.asset,([b])=>b.from.chainId++,
    ([b])=>b.to.genesis=b.from.genesis,([b])=>b.to.bridgeRuntimeSha256='a'.repeat(64),
    ([b])=>b.from.assetRuntimeSha256='0'.repeat(64),([b])=>b.to.decimals=18,
    ([b])=>b.policy='b'.repeat(64),([b])=>b.route='b'.repeat(64),
    ([b])=>b.units='799',([b])=>b.nonce=5,([b])=>b.expires++,([b])=>b.payee='alice',
    p=>p[1]='0'.repeat(6618),([b])=>b.extra=true
  ]) fails(lab,()=>lab.submit(change(wire,edit)));
  fails(lab,()=>lab.submit(wire+'\n'),/noncanonical/);
  fails(other,()=>other.submit(wire),/session/);
  lab.submit(wire);
  fails(lab,()=>lab.submit(wire),/duplicate/);
  const next=lab.prepare('lock','alice','bob','1','1');
  lab.advance('source',30);
  fails(lab,()=>lab.submit(next),/expired/);
});

test('Lab enforces source-specific checkpoint buffers on the correct clock',()=>{
  const lab=createLab(),tx=lock(lab);
  lab.advance('source',1);
  lab.advance('destination',100);
  fails(lab,()=>lab.attest('lock',tx),/block buffer/);
  fails(lab,()=>lab.attest('burn',tx),/missing/);
  lab.advance('source',1);
  lab.consume('lock',lab.attest('lock',tx));
  const back=burn(lab);
  lab.advance('destination',7);
  fails(lab,()=>lab.attest('burn',back),/block buffer/);
  lab.advance('destination',1);
  lab.consume('burn',lab.attest('burn',back));
  assert.equal(balanced(lab).locked,'0');
});

test('Lab accepts only two distinct valid checkpoint approvals for the unmodified session and event',()=>{
  const lab=createLab(),proof=mintProof(lab);
  const foreign=mintProof(createLab());
  fails(lab,()=>lab.consume('lock',foreign),/session/);
  fails(lab,()=>lab.consume('burn',proof),/direction/);
  for(const edit of [
    ([,s])=>s.pop(),([,s])=>s[1]=s[0],([,s])=>s[1][0]=2,
    ([,s])=>s[0][1]=JSON.parse(foreign)[1][0][1],
    ([b])=>b.event.intent.from.genesis='c'.repeat(64),([b])=>b.event.intent.to.asset='0x'+'f'.repeat(40),
    ([b])=>b.event.tx='e'.repeat(64),([b])=>b.event.index=1,
    ([b])=>b.event.intent.units='2',([b])=>b.checkpoint++,([b])=>b.event.height++
  ]) fails(lab,()=>lab.consume('lock',change(proof,edit)));
  lab.consume('lock',proof);
  assert.equal(balanced(lab).wrapped,'1000000');
});

test('Lab preserves pending work and replay history across a pause and delayed resumption',()=>{
  const lab=createLab();
  const spent=mintProof(lab);
  lab.consume('lock',spent);
  const next=mintProof(lab);
  const request=lab.prepare('burn','bob','alice','1','0');
  lab.pause();
  fails(lab,()=>lab.submit(request),/paused/);
  fails(lab,()=>lab.consume('lock',next),/paused/);
  lab.advance('source',12);
  lab.advance('destination',11);
  fails(lab,()=>lab.resume(),/delay/);
  lab.advance('destination',1);
  lab.resume();
  fails(lab,()=>lab.consume('lock',spent),/already consumed/);
  lab.consume('lock',next);
  lab.submit(request);
  assert.equal(balanced(lab).pendingRelease,'1');
});

test('Lab enforces rolling and outstanding caps even with undelivered mint events',()=>{
  const lab=createLab();
  for(let wave=0;wave<5;wave++){
    for(let i=0;i<10;i++) lock(lab);
    lab.advance('source',3599);
    fails(lab,()=>lock(lab,'1'),/rolling limit/);
    lab.advance('source',1);
  }
  assert.equal(balanced(lab).pendingMint,'50000000');
  fails(lab,()=>lock(lab,'1'),/outstanding cap/);
});
