import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {reviewAsset} from '../shielded-policy/review.mjs';

const id = c => c.repeat(64);
const privatePolicy = () => ({
  network:'talva-devnet-1',chainId:771811,genesis:id('a'),assetId:id('b'),
  implementationSha256:id('c'),mode:'shielded-only',kind:'fixed-supply',
  publicFallback:false,bridge:'disabled',ownerTelemetry:'delayed-coarse-network-aggregates',reservePolicy:'none',
});
const publicPolicy = () => ({...privatePolicy(),mode:'public',
  bridge:'public-offline-review-only',ownerTelemetry:'public-ledger-and-node-health'});
const refs = (checks) => checks.map((check,i)=>({check,artifactSha256:(i+1).toString(16).padStart(64,'0')}));
const coverage = (p, references=[]) => reviewAsset(p,{...p},{scope:{...p},references});
const cliPath = fileURLToPath(new URL('../shielded-policy/cli.mjs',import.meta.url));

test('empty shielded dossier fails closed and includes private acceptance gates',()=>{
  const report = coverage(privatePolicy());
  assert.deepEqual([report.referencesComplete,report.state,report.activationAuthorized,report.executionAvailable,
    report.independentVerification,report.publicFallback],[false,'disabled',false,false,false,false]);
  assert.ok(report.missing.includes('bounded-proof-cost-and-public-lane-isolation'));
  assert.ok(report.missing.includes('delayed-coarse-operator-telemetry-review'));
  assert.ok(report.missing.includes('private-authorization-conservation-and-atomic-failure'));
  assert.ok(report.missing.includes('network-fee-relay-and-low-volume-metadata-review'));
});
test('complete references are not independent verification or activation',()=>{
  const policy = privatePolicy(), needed = coverage(policy).missing;
  const report = coverage(policy,refs(needed).reverse());
  assert.equal(report.referencesComplete,true);
  assert.equal(report.state,'disabled');
  assert.equal(report.independentVerification,false);
  assert.equal(report.activationAuthorized,false);
  assert.equal(report.executionAvailable,false);
  assert.deepEqual(report.missing,[]);
  assert.deepEqual(report.references.map(ref=>ref.check),needed);
});
test('visibility changes, fallback, live routes and sensitive telemetry are rejected',()=>{
  const p = privatePolicy(), pub = publicPolicy();
  assert.throws(()=>reviewAsset(pub,p,{scope:p,references:[]}),/cannot be changed/);
  assert.throws(()=>reviewAsset(p,pub,{scope:pub,references:[]}),/cannot be changed/);
  assert.throws(()=>coverage({...p,mode:'hybrid'}),/unsupported/);
  assert.throws(()=>coverage({...p,publicFallback:true}),/fallback/);
  assert.throws(()=>coverage({...p,bridge:'public-offline-review-only'}),/cannot be routed/);
  assert.throws(()=>coverage({...p,ownerTelemetry:'per-asset-volume'}),/telemetry/);
  assert.throws(()=>coverage({...pub,bridge:'enabled'}),/offline/);
  assert.equal(coverage(pub).missing.length,2);
});
test('a separate review binds genesis, asset, implementation, scope and exact fields',()=>{
  const p = privatePolicy();
  for (const key of ['genesis','assetId','implementationSha256']) {
    assert.throws(()=>reviewAsset({...p,[key]:id('f')},p,{scope:p,references:[]}),/does not match/);
    assert.throws(()=>reviewAsset(p,p,{scope:{...p,[key]:id('f')},references:[]}),/scope/);
  }
  assert.throws(()=>coverage({...p,chainId:1}),/development chain/);
  assert.throws(()=>coverage({...p,assetId:id('0')}),/nonzero identities/);
  assert.throws(()=>coverage({...p,activationAuthorized:true}),/unexpected fields/);
  assert.throws(()=>reviewAsset(p,p,{scope:p,references:[],independentVerification:true}),/unexpected fields/);
});
test('stablecoin keeps reserve evidence and authority separate in both modes',()=>{
  for (const fixture of [publicPolicy,privatePolicy]) {
    const p = {...fixture(),kind:'governed-stablecoin',reservePolicy:'separate-custody-and-governance'};
    assert.throws(()=>coverage({...p,reservePolicy:'none'}),/reserve policy/);
    const list = coverage(p).missing;
    for (const check of ['reserve-attestation-and-supply-reconciliation',
      'separate-reserve-custody-and-signer-governance','authorized-issuance-burn-redemption-and-incident-review']) {
      assert.ok(list.includes(check));
    }
    const report = coverage(p,refs(list.filter(check=>!check.startsWith('reserve-attestation'))));
    assert.equal(report.referencesComplete,false);
    assert.deepEqual(report.missing,['reserve-attestation-and-supply-reconciliation']);
  }
});
test('reject invalid, unsupported or duplicate evidence labels and malformed digests',()=>{
  const p=privatePolicy(), check=coverage(p).missing[0];
  assert.throws(()=>coverage(p,refs(['operator-approved'])),/unrecognized/);
  assert.throws(()=>coverage(p,refs([check,check])),/duplicate/);
  assert.throws(()=>coverage(p,[{check,artifactSha256:id('0')}]),/digest/);
  assert.throws(()=>coverage(p,[{check,artifactSha256:id('f'),verified:true}]),/unexpected fields/);
  assert.throws(()=>coverage(p,new Array(99).fill({})),/bounded list/);
});
test('CLI verifies only completeness; missing references, malformed and oversized files fail',()=>{
  const dir=mkdtempSync(join(tmpdir(),'talva-policy-'));
  try {
    const proposal=join(dir,'proposal.json'), retained=join(dir,'retained.json'), evidence=join(dir,'evidence.json');
    const p=privatePolicy();
    const write=(file,body)=>writeFileSync(file,JSON.stringify(body));
    write(proposal,p); write(retained,p); write(evidence,{scope:p,references:[]});
    const run=()=>spawnSync(process.execPath,[cliPath,'review',proposal,retained,evidence],{encoding:'utf8',timeout:3000});
    const missing=run();
    assert.equal(missing.status,3);
    assert.equal(JSON.parse(missing.stdout).state,'disabled');
    write(evidence,{scope:p,references:refs(coverage(p).missing)});
    const complete=run();
    assert.equal(complete.status,0);
    assert.equal(JSON.parse(complete.stdout).activationAuthorized,false);
    writeFileSync(evidence,'{');
    assert.equal(run().status,2);
    writeFileSync(evidence,' '.repeat(32769));
    assert.match(run().stderr,/32 KiB/);
    assert.equal(run().status,2);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
