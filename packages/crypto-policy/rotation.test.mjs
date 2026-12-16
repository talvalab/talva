import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verify} from 'node:crypto';
import {inventory, preflight} from './preflight.mjs';
import {sample, rotationBytes, rehearse} from './rotation.mjs';

test('the SDK signs only the current profile and the local inventory matches', async () => {
  const report = await preflight();
  assert.deepEqual(report.blockers, []);
  assert.equal(report.liveActivation, false);
  assert.equal(report.sdk.v2Refused, true);
  assert.equal(report.sdk.signedEnvelopeBytes, 10900);
  assert.equal(report.sizeEstimate.extraHexBytes, 0);
  assert.equal(report.rotation.accountPreserved, true);
  assert.deepEqual(report.sources.filter(s => !s.markersPresent), []);
});

test('a changed key binding is flagged for review', async () => {
  const result = await inventory(async url => {
    const source = await readFile(url, 'utf8');
    return url.pathname.endsWith('/state.go') ? source.replace('TALVA/account/v1','TALVA/account/v2') : source;
  });
  assert.deepEqual(result.filter(s => !s.markersPresent).map(s => s.role), ['account identity']);
});

test('a size estimate cannot activate ML-DSA-87, unknown suites fail closed', async () => {
  const report = await preflight('ml-dsa-87');
  assert.equal(report.liveActivation, false);
  assert.equal(report.sdk.suite, 'ml-dsa-65');
  assert.equal(report.sizeEstimate.extraHexBytes, 3916);
  assert.equal(report.sizeEstimate.projectedEnvelopeBytes, 14816);
  assert.equal(report.sizeEstimate.extraIntrinsicGas, 15664);
  assert.equal(report.blockers.length, 1);
  await assert.rejects(preflight('ed25519'), /Unknown comparison/);
});

test('the simulated transition preserves identity and consumes the nonce only inside the window', () => {
  const {account,next,signatures} = sample();
  assert.deepEqual(rehearse(account,next,signatures,99), {phase:'waiting',snapshot:account});
  for (const h of [100,120]) {
    const {phase,snapshot} = rehearse(account,next,signatures,h);
    assert.equal(phase, 'simulated');
    assert.equal(snapshot.key, next.key);
    assert.equal(snapshot.id, account.id);
    assert.equal(snapshot.nonce, '8');
    assert.equal(snapshot.version, 2);
    assert.throws(() => rehearse(snapshot,next,signatures,h), /key version/);
  }
  assert.equal(account.version, 1);
  assert.throws(() => rehearse(account,next,signatures,121), /expired/);
});

test('both distinct key holders must sign the identical domain-bound transcript', () => {
  const {account,next,signatures:[a,b]} = sample();
  const bytes = rotationBytes(account,next);
  const otherDomain = Buffer.concat([Buffer.from('TALVA/sponsor/v1\0'), bytes.subarray(bytes.indexOf(0)+1)]);
  assert.equal(verify(null, otherDomain, account.key, a), false);
  for (const proofs of [[a],[a,a],[b,a],[a,b.subarray(1)],[a,b,a],new Array(2)]) {
    assert.throws(() => rehearse(account,next,proofs,100));
  }
  assert.throws(() => rehearse(account,{...next,key:account.key},[a,b],100), /distinct/);
});

test('a different chain, authority, activation, expiry or nonce cannot reuse approvals', () => {
  const {account,next,signatures} = sample();
  const other = sample();
  for (const change of [{genesis:'b'.repeat(64)},{nonce:'8'},{id:other.account.id},
    {version:0},{suite:'unknown'},{nonce:'07'}]) {
    assert.throws(() => rehearse({...account,...change},next,signatures,100));
  }
  for (const change of [{key:other.next.key},{suite:'ml-dsa-87'},{activation:99},
    {activation:121},{expiry:121},{version:1},{activation:NaN}]) {
    assert.throws(() => rehearse(account,{...next,...change},signatures,100));
  }
});

test('two valid signatures cannot bypass a compromised key or a pending vault', () => {
  const {account,next,signatures} = sample();
  for (const compromised of [true,undefined]) {
    assert.throws(() => rehearse({...account,compromised},next,signatures,100), /untrusted/);
  }
  assert.throws(() => rehearse({...account,openVault:true},next,signatures,100), /vault/);
});
