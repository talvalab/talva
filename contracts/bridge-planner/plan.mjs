import { createHash } from 'node:crypto';

const MAX_UINT256 = (1n << 256n) - 1n;
const PINS_KEYS = ['source', 'destination'];
const ENDPOINT_KEYS = ['chainId', 'genesis', 'asset', 'assetRuntimeSha256', 'bridge', 'bridgeRuntimeSha256', 'decimals'];
const LIMIT_KEYS = ['minTransferBaseUnits', 'maxTransferBaseUnits', 'maxPerWindowBaseUnits', 'maxOutstandingBaseUnits', 'windowSeconds'];
const ACCESS_KEYS = ['adminIds', 'adminThreshold', 'pauseIds'];
const FINALITY_KEYS = ['model', 'minBlocksAfterEvent'];
const REQUIREMENTS = Object.freeze([
  'independent-chain-genesis-and-exact-asset-and-adapter-code-verification',
  'verified-source-event-and-destination-finality-with-chain-specific-proof-verifier',
  'atomic-consume-of-source-event-and-destination-balance-change',
  'one-canonical-lock-to-one-mint-and-burn-before-release-with-segregated-custody',
  'on-chain-per-transfer-rolling-window-and-outstanding-cap-enforcement',
  'independent-threshold-governance-pause-only-emergency-role-and-delayed-unpause',
  'proxy-implementation-and-upgrade-control-review-or-immutable-code',
  'independent-security-review-and-disposable-network-reconciliation-drill',
]);
const REPLAY_FIELDS = Object.freeze([
  'protocolVersion', 'routeIdentity', 'direction', 'sourceGenesis', 'sourceBridge',
  'sourceTxHash', 'sourceEventIndex', 'destinationGenesis', 'destinationBridge',
]);

function requirePlan(condition, message) {
  if (!condition) throw new Error('bridge planner: ' + message);
}

function record(value, keys, label) {
  requirePlan(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)),
    label + ' has missing or unsupported fields');
}

function exactHex(value, bytes, prefix = '') {
  return typeof value === 'string' && value.length === (bytes * 2) + prefix.length &&
    value.startsWith(prefix) && /^[0-9a-f]+$/.test(value.slice(prefix.length)) &&
    value.slice(prefix.length) !== '0'.repeat(bytes * 2);
}

function integer(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function baseUnits(value) {
  if (typeof value !== 'string' || value.length > 78 || !/^[1-9][0-9]*$/.test(value)) return false;
  const units = BigInt(value);
  return units <= MAX_UINT256 && units.toString() === value;
}

function endpoint(value, label) {
  record(value, ENDPOINT_KEYS, label);
  const { chainId, genesis, asset, assetRuntimeSha256, bridge, bridgeRuntimeSha256, decimals } = value;
  requirePlan(integer(chainId, 1, Number.MAX_SAFE_INTEGER) && exactHex(genesis, 32) &&
    exactHex(asset, 20, '0x') && exactHex(bridge, 20, '0x') && asset !== bridge &&
    exactHex(assetRuntimeSha256, 32) && exactHex(bridgeRuntimeSha256, 32) && integer(decimals, 0, 18),
    label + ' must pin its chain ID, genesis, distinct contracts, exact runtime SHA-256 and decimals');
  return { chainId, genesis, asset, assetRuntimeSha256, bridge, bridgeRuntimeSha256, decimals };
}

function endpointIdentity(value) {
  const { chainId, genesis, asset, bridge } = value;
  return { chainId, genesis, asset, bridge };
}

function finality(value, label) {
  record(value, FINALITY_KEYS, label);
  requirePlan(value.model === 'verified-finalized-block' &&
    integer(value.minBlocksAfterEvent, 0, 1000000), label + ' requires a finalized-block proof policy and an explicit block buffer');
  return { model: value.model, minBlocksAfterEvent: value.minBlocksAfterEvent };
}

function limits(value) {
  record(value, LIMIT_KEYS, 'limits');
  const { minTransferBaseUnits, maxTransferBaseUnits, maxPerWindowBaseUnits, maxOutstandingBaseUnits, windowSeconds } = value;
  requirePlan([minTransferBaseUnits, maxTransferBaseUnits, maxPerWindowBaseUnits, maxOutstandingBaseUnits].every(baseUnits),
    'transfer and capacity limits must be positive canonical uint256 base-unit strings');
  requirePlan(BigInt(minTransferBaseUnits) <= BigInt(maxTransferBaseUnits) &&
    BigInt(maxTransferBaseUnits) <= BigInt(maxPerWindowBaseUnits) &&
    BigInt(maxPerWindowBaseUnits) <= BigInt(maxOutstandingBaseUnits) && integer(windowSeconds, 60, 604800),
    'limits must increase from transaction through rolling window to outstanding, with a 60–604800 second window');
  return { minTransferBaseUnits, maxTransferBaseUnits, maxPerWindowBaseUnits, maxOutstandingBaseUnits, windowSeconds };
}

function identities(values, min, max, label) {
  requirePlan(Array.isArray(values) && integer(values.length, min, max) &&
    [...values].every(id => exactHex(id, 32)) && new Set(values).size === values.length,
    label + ' requires distinct nonzero 32-byte public identity fingerprints');
  return [...values].sort();
}

function governance(value) {
  record(value, ACCESS_KEYS, 'governance');
  const adminIds = identities(value.adminIds, 3, 15, 'admin role');
  const pauseIds = identities(value.pauseIds, 1, 15, 'pause-only role');
  requirePlan(integer(value.adminThreshold, 2, adminIds.length) &&
    value.adminThreshold > adminIds.length / 2 &&
    !pauseIds.some(id => adminIds.includes(id)), 'admin quorum must be a majority of distinct admins, separate from pause-only identities');
  return { adminIds, adminThreshold: value.adminThreshold, pauseIds };
}

function digest(domain, value) {
  return createHash('sha256').update(domain + '\0' + JSON.stringify(value)).digest('hex');
}

/**
 * Accept a user proposal and separately retained identity pins. This is an
 * offline policy description, never a verifier of remote state or a bridge.
 */
export function planRoute(request, pins) {
  record(request, ['source', 'destination', 'finality', 'limits', 'governance'], 'request');
  record(pins, PINS_KEYS, 'pins');
  record(request.finality, PINS_KEYS, 'finality');
  const source = endpoint(request.source, 'source');
  const destination = endpoint(request.destination, 'destination');
  const pinSource = endpoint(pins.source, 'source pins');
  const pinDestination = endpoint(pins.destination, 'destination pins');
  requirePlan(JSON.stringify(source) === JSON.stringify(pinSource) &&
    JSON.stringify(destination) === JSON.stringify(pinDestination),
    'proposal must match separately retained endpoint pins');
  requirePlan(source.chainId !== destination.chainId && source.genesis !== destination.genesis &&
    source.decimals === destination.decimals, 'route requires distinct chain IDs and genesis hashes and matching token decimals');

  const routeIdentity = digest('TALVA/bridge-route/id/v1', {
    source: endpointIdentity(source), destination: endpointIdentity(destination), custodyModel: 'lock-mint/burn-release',
  });
  const plan = {
    version: 1, purpose: 'offline-bridge-route-review-only',
    state: 'disabled', review: 'configuration-only', executionAvailable: false,
    independentVerification: false, supportsNativeCurrency: false, supportsShieldedAssets: false,
    routeIdentity, source, destination,
    custodyModel: { outbound: 'lock-then-mint', return: 'burn-then-release', capacityAccounting: 'conserved-per-route' },
    replayProtectionRequired: [...REPLAY_FIELDS],
    finality: { source: finality(request.finality.source, 'source finality'),
      destination: finality(request.finality.destination, 'destination finality') },
    limits: limits(request.limits), governance: governance(request.governance),
    enforcement: 'not-implemented',
    requiredBeforeAnyActivation: [...REQUIREMENTS],
  };
  return { ...plan, policyFingerprint: digest('TALVA/bridge-route/policy/v1', plan) };
}

/** A fingerprint match detects policy changes; it is not a signature or proof. */
export function reviewRoute(request, pins, trustedFingerprint) {
  requirePlan(exactHex(trustedFingerprint, 32), 'a separately retained policy fingerprint is required');
  const plan = planRoute(request, pins);
  requirePlan(plan.policyFingerprint === trustedFingerprint, 'policy fingerprint mismatch');
  return plan;
}
