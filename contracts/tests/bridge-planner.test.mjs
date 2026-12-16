import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { planRoute, reviewRoute } from '../bridge-planner/plan.mjs';

const hex = n => n.toString(16).padStart(2, '0');
const digest = n => hex(n).repeat(32);
const address = n => '0x' + hex(n).repeat(20);
const endpoint = (chainId, n) => ({ chainId, genesis: digest(n), asset: address(n + 1),
  assetRuntimeSha256: digest(n + 2), bridge: address(n + 3), bridgeRuntimeSha256: digest(n + 4), decimals: 6 });
function fixture() {
  const pins = { source: endpoint(771811, 1), destination: endpoint(771812, 8) };
  const request = { ...structuredClone(pins), finality: {
    source: { model: 'verified-finalized-block', minBlocksAfterEvent: 0 },
    destination: { model: 'verified-finalized-block', minBlocksAfterEvent: 8 },
  }, limits: {
    minTransferBaseUnits: '1', maxTransferBaseUnits: '1000000', maxPerWindowBaseUnits: '10000000',
    maxOutstandingBaseUnits: '50000000', windowSeconds: 3600,
  }, governance: { adminIds: [digest(17), digest(16), digest(18)], adminThreshold: 2,
    pauseIds: [digest(19)] } };
  return { pins, request };
}

test('route produces exact deterministic, disabled configuration, with neither transactions nor assertions of proof', () => {
  const { pins, request } = fixture();
  const route = planRoute(request, pins);
  assert.match(route.routeIdentity, /^[0-9a-f]{64}$/);
  assert.match(route.policyFingerprint, /^[0-9a-f]{64}$/);
  assert.deepEqual(route, reviewRoute(request, pins, route.policyFingerprint));
  assert.equal(route.state, 'disabled');
  assert.equal(route.executionAvailable, false);
  assert.equal(route.independentVerification, false);
  assert.equal(route.enforcement, 'not-implemented');
  assert.equal(route.supportsNativeCurrency, false);
  assert.equal(route.supportsShieldedAssets, false);
  assert.deepEqual(route.replayProtectionRequired, ['protocolVersion', 'routeIdentity', 'direction', 'sourceGenesis',
    'sourceBridge', 'sourceTxHash', 'sourceEventIndex', 'destinationGenesis', 'destinationBridge']);
  assert.match(route.requiredBeforeAnyActivation.join(' '), /atomic-consume.*reconciliation-drill/);
  assert.notEqual(route.routeIdentity, route.policyFingerprint);
  assert.equal(Object.hasOwn(route, 'unsigned'), false);

  request.governance.adminIds.reverse();
  request.source = Object.fromEntries(Object.entries(request.source).reverse());
  pins.destination = Object.fromEntries(Object.entries(pins.destination).reverse());
  assert.deepEqual(route, planRoute(request, pins));
});

test('changing a limit or code version does not reset route identity or grandfather policy approval', () => {
  const { pins, request } = fixture();
  const baseline = planRoute(request, pins);
  request.limits.maxTransferBaseUnits = '900000';
  const limit = planRoute(request, pins);
  assert.equal(baseline.routeIdentity, limit.routeIdentity);
  assert.notEqual(baseline.policyFingerprint, limit.policyFingerprint);
  assert.throws(() => reviewRoute(request, pins, baseline.policyFingerprint), /policy fingerprint mismatch/);
  request.source.bridgeRuntimeSha256 = pins.source.bridgeRuntimeSha256 = digest(20);
  const upgrade = planRoute(request, pins);
  assert.equal(limit.routeIdentity, upgrade.routeIdentity);
  assert.notEqual(limit.policyFingerprint, upgrade.policyFingerprint);
  request.source.bridge = pins.source.bridge = address(21);
  assert.notEqual(planRoute(request, pins).routeIdentity, baseline.routeIdentity);
});

test('each endpoint must match separately retained chain, asset, bridge and runtime pins', () => {
  for (const [key, replacement] of Object.entries({
    chainId: 771813, genesis: digest(24), asset: address(24), assetRuntimeSha256: digest(24),
    bridge: address(25), bridgeRuntimeSha256: digest(25), decimals: 8,
  })) {
    const { pins, request } = fixture();
    request.destination[key] = replacement;
    assert.throws(() => planRoute(request, pins), /retained endpoint pins/, key);
  }
  const { pins, request } = fixture();
  request.destination.chainId = pins.destination.chainId = request.source.chainId;
  assert.throws(() => planRoute(request, pins), /distinct chain IDs/);
  request.destination.chainId = pins.destination.chainId = 771812;
  request.destination.genesis = pins.destination.genesis = request.source.genesis;
  assert.throws(() => planRoute(request, pins), /distinct chain IDs/);
});

test('reverse source/destination onboarding changes identity; return is an explicit leg in the same custody model', () => {
  const { pins, request } = fixture();
  const baseline = planRoute(request, pins);
  [request.source, request.destination] = [request.destination, request.source];
  [pins.source, pins.destination] = [pins.destination, pins.source];
  assert.notEqual(planRoute(request, pins).routeIdentity, baseline.routeIdentity);
  assert.equal(baseline.custodyModel.return, 'burn-then-release');
});

test('rejects invalid endpoint identities, mismatched decimals, and non-proof finality models', () => {
  for (const [key, replacement] of Object.entries({
    genesis: '0'.repeat(64), asset: address(0), bridge: address(0), bridgeRuntimeSha256: '0'.repeat(64),
    decimals: 36, chainId: Number.MAX_SAFE_INTEGER + 1,
  })) {
    const { pins, request } = fixture();
    request.source[key] = pins.source[key] = replacement;
    assert.throws(() => planRoute(request, pins), /pin its chain ID/, key);
  }
  const { pins, request } = fixture();
  request.destination.decimals = pins.destination.decimals = 8;
  assert.throws(() => planRoute(request, pins), /matching token decimals/);
  request.destination.decimals = pins.destination.decimals = 6;
  request.finality.source.model = 'confirmations-only';
  assert.throws(() => planRoute(request, pins), /finalized-block proof/);
  request.finality.source.model = 'verified-finalized-block';
  request.finality.destination.minBlocksAfterEvent = -1;
  assert.throws(() => planRoute(request, pins), /explicit block buffer/);
});

test('limits are exact base units and inbound/outstanding capacity cannot invert', () => {
  for (const amount of [0, '0', '001', '1e4', '1.2', '-1', '2\n', (1n << 256n).toString()]) {
    const { pins, request } = fixture();
    request.limits.minTransferBaseUnits = amount;
    assert.throws(() => planRoute(request, pins), /canonical uint256/);
  }
  const { pins, request } = fixture();
  request.limits.maxOutstandingBaseUnits = '9999999';
  assert.throws(() => planRoute(request, pins), /limits must increase/);
  request.limits.maxOutstandingBaseUnits = ((1n << 256n) - 1n).toString();
  assert.equal(planRoute(request, pins).limits.maxOutstandingBaseUnits, request.limits.maxOutstandingBaseUnits);
  request.limits.windowSeconds = 30;
  assert.throws(() => planRoute(request, pins), /second window/);
});

test('fail closed on duplicated or overlapping identities, nonmajority quorum and claimed activation evidence', () => {
  const { pins, request } = fixture();
  request.governance.adminIds[2] = request.governance.adminIds[0];
  assert.throws(() => planRoute(request, pins), /distinct nonzero/);
  request.governance.adminIds[2] = digest(22);
  request.governance.pauseIds[0] = request.governance.adminIds[0];
  assert.throws(() => planRoute(request, pins), /separate from pause-only/);
  request.governance.pauseIds[0] = digest(23);
  request.governance.adminIds.push(digest(24));
  assert.throws(() => planRoute(request, pins), /admin quorum must be a majority/);
  request.governance.adminThreshold = 3;
  request.state = 'approved';
  assert.throws(() => planRoute(request, pins), /unsupported fields/);
  delete request.state;
  request.finality.source.verified = true;
  assert.throws(() => planRoute(request, pins), /unsupported fields/);
});

test('CLI rejects wrong digest and bounded inputs, and returns the canonical disabled plan on supported requests', () => {
  const dir = mkdtempSync(join(tmpdir(), 'talva-bridge-plan-'));
  try {
    const { pins, request } = fixture();
    const cli = fileURLToPath(new URL('../bridge-planner/cli.mjs', import.meta.url));
    const pinFile = join(dir, 'pins.json');
    const requestFile = join(dir, 'request.json');
    writeFileSync(pinFile, JSON.stringify(pins));
    writeFileSync(requestFile, JSON.stringify(request));
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10000 });
    const planned = run('plan', pinFile, requestFile);
    assert.equal(planned.status, 0, planned.stderr);
    const plan = JSON.parse(planned.stdout);
    assert.deepEqual(plan, planRoute(request, pins));
    const reviewed = run('review', pinFile, requestFile, plan.policyFingerprint);
    assert.equal(reviewed.status, 0, reviewed.stderr);
    assert.equal(reviewed.stdout, planned.stdout);
    const mismatch = run('review', pinFile, requestFile, digest(25));
    assert.equal(mismatch.status, 2);
    assert.equal(mismatch.stdout, '');
    assert.match(mismatch.stderr, /fingerprint mismatch/);
    writeFileSync(requestFile, Buffer.alloc(32769));
    const huge = run('plan', pinFile, requestFile);
    assert.equal(huge.status, 2);
    assert.match(huge.stderr, /bounded regular JSON file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
