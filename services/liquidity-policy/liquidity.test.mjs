import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {toPublic} from '../control-plane/policy.mjs';
import {createLiquidityPreview, snapshotMessage} from './index.mjs';

const pair = generateKeyPairSync('ml-dsa-65'), other = generateKeyPairSync('ml-dsa-65');
const genesis = 'a'.repeat(64), source = 'b'.repeat(64), recipient = 'c'.repeat(64);
const revision = 'd'.repeat(64), now = Date.UTC(2026, 11, 12, 20, 0);
const input = {asset: 'TLV', genesis, network: 'talva-devnet-1', venue: 'fixture-one', recipient, amount: '100', maxFee: '3'};
function policy(overrides = {}) {
  return {genesis, source, asset: 'TLV', snapshotPublicKey: toPublic(pair.publicKey),
    minReserve: '500', maxPerMove: '103', maxPerDay: '200', venues: [{id: input.venue, recipient}], revision, ...overrides};
}
function snapshot(f = {}) {
  const observed = f.observed ?? now - 2_000;
  return {type: 'talva-devnet-operator-attested', network: 'talva-devnet-1', genesis, asset: 'TLV', source,
    revision, height: 10, block: 'e'.repeat(64), observed, utcDay: Math.floor(observed / 86_400_000),
    balance: '900', pendingOutflow: '25', usedOrReserved: '75', ...f};
}
function signed(s = snapshot(), key = pair.privateKey) {
  return {snapshot: s, signature: sign(null, snapshotMessage(s), key).toString('base64url')};
}

test('accepted projection accounts for gross debit, in-flight treasury outflows, caps and time', () => {
  const result = createLiquidityPreview(policy())(input, signed(), now);
  assert.equal(result.mode, 'preview-only');
  assert.equal(result.executable, false);
  assert.equal(result.finality, 'operator-attestation-not-independent-proof');
  assert.equal(result.projectedReserve, '772');
  assert.equal(result.projectedUsedOrReserved, '178');
  assert.equal(result.expiresAt, now + 30_000);
  assert.match(result.previewDigest, /^[0-9a-f]{64}$/);
});

test('wrong recipient, anonymous venue, unsupported asset and chain cannot pass', () => {
  const config = policy(), preview = createLiquidityPreview(config);
  const alt = 'f'.repeat(64);
  config.venues[0].recipient = alt; // caller's mutable configuration is detached
  for (const terms of [{recipient: alt}, {venue: 'not-listed'}, {asset: 'USDT'}, {genesis: alt},
    {network: 'mainnet'}, {amount: '010'}, {maxFee: 1}, {privateKey: 'x'}]) {
    assert.throws(() => preview({...input, ...terms}, signed(), now));
  }
  assert.doesNotThrow(() => preview(input, signed(), now));
});

test('never treats unsigned, tampered, stale, future or mismatched ledger evidence as valid', () => {
  const preview = createLiquidityPreview(policy());
  const base = signed();
  for (const f of [{source: 'f'.repeat(64)}, {genesis: 'f'.repeat(64)}, {revision: 'f'.repeat(64)},
    {observed: now - 60_000}, {observed: now + 1}]) {
    assert.throws(() => preview(input, signed(snapshot(f)), now));
  }
  assert.throws(() => preview(input, signed(snapshot(), other.privateKey), now), /unverified snapshot/);
  assert.throws(() => preview(input, {...base, snapshot: {...base.snapshot, balance: '999999'}}, now), /unverified snapshot/);
  assert.throws(() => preview(input, {}, now));
});

test('fails at minimum reserve, gross move cap and cumulative daily cap without state mutation', () => {
  const preview = createLiquidityPreview(policy());
  assert.throws(() => preview({...input, amount: '101'}, signed(), now), /per-move/);
  assert.throws(() => preview(input, signed(snapshot({usedOrReserved: '98'})), now), /daily limit/);
  assert.throws(() => preview(input, signed(snapshot({balance: '627'})), now), /reserve floor/);
  assert.throws(() => preview(input, signed(snapshot({balance: '670', pendingOutflow: '100'})), now), /reserve floor/);
  const atBoth = preview(input, signed(snapshot({balance: '628', usedOrReserved: '97'})), now);
  assert.equal(atBoth.projectedReserve, '500');
  assert.equal(atBoth.projectedUsedOrReserved, '200');
});

test('new UTC day requires new signed state even if previous evidence is fresh by clock', () => {
  const preview = createLiquidityPreview(policy());
  const midnight = Date.UTC(2026, 11, 13), evidence = signed(snapshot({observed: midnight - 1_000}));
  assert.equal(preview(input, evidence, midnight - 500).expiresAt, midnight);
  assert.throws(() => preview(input, evidence, midnight), /wrong or stale/);
});
