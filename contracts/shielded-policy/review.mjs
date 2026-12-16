// Dossier schema and coverage gate only. Never used to authorize deployment.
const policyKeys = ['network','chainId','genesis','assetId','implementationSha256','mode','kind',
  'publicFallback','bridge','ownerTelemetry','reservePolicy'];
const commonChecks = ['asset-identity-and-immutable-visibility-review','disposable-network-end-to-end'];
const shieldedChecks = [
  'external-proof-system-and-implementation-review',
  'private-authorization-conservation-and-atomic-failure',
  'domain-bound-nullifier-and-duplication-tests',
  'wallet-private-receive-spend-recovery-and-selective-disclosure',
  'network-fee-relay-and-low-volume-metadata-review',
  'bounded-proof-cost-and-public-lane-isolation',
  'delayed-coarse-operator-telemetry-review',
];
const stablecoinChecks = [
  'separate-reserve-custody-and-signer-governance',
  'reserve-attestation-and-supply-reconciliation',
  'authorized-issuance-burn-redemption-and-incident-review',
];
const require = (ok, message) => { if (!ok) throw new Error('asset preflight: ' + message); };
function fields(value, expected, label) {
  require(value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key)),
    label + ' has missing or unexpected fields');
}
const fingerprint = value => typeof value === 'string' && value.length === 64 &&
  /^[a-f0-9]+$/.test(value) && value !== '0'.repeat(64);

function policy(input, label) {
  fields(input, policyKeys, label);
  require(input.network === 'talva-devnet-1' && input.chainId === 771811 &&
    [input.genesis,input.assetId,input.implementationSha256].every(fingerprint),
    'expected development chain and exact nonzero identities');
  require(['public','shielded-only'].includes(input.mode) &&
    ['fixed-supply','governed-stablecoin'].includes(input.kind),'unsupported asset mode or template');
  require(input.publicFallback === false, 'public fallback is forbidden');
  if (input.mode === 'shielded-only') {
    require(input.bridge === 'disabled','shielded assets cannot be routed to a bridge');
    require(input.ownerTelemetry === 'delayed-coarse-network-aggregates',
      'shielded telemetry must exclude assets, accounts, proofs and individual activity');
  } else {
    require(['disabled','public-offline-review-only'].includes(input.bridge),
      'public bridge proposals may only be reviewed offline');
    require(input.ownerTelemetry === 'public-ledger-and-node-health','expected public telemetry policy');
  }
  const reservePolicy = input.kind === 'governed-stablecoin' ? 'separate-custody-and-governance' : 'none';
  require(input.reservePolicy === reservePolicy,'reserve policy does not match the asset template');
  return Object.fromEntries(policyKeys.map(key => [key,input[key]]));
}

export function reviewAsset(proposal, retainedPolicy, evidence) {
  const retained = policy(retainedPolicy,'retained policy');
  const selected = policy(proposal,'proposal');
  require(retained.mode === selected.mode,'asset transfer mode cannot be changed');
  require(policyKeys.every(key => retained[key] === selected[key]),
    'proposal does not match the separately retained asset and release policy');
  fields(evidence,['scope','references'],'evidence dossier');
  fields(evidence.scope,policyKeys,'evidence scope');
  require(policyKeys.every(key => retained[key] === evidence.scope[key]),
    'evidence scope must match the separately retained asset, release and policy');

  const needed = [...commonChecks,
    ...(selected.mode === 'shielded-only' ? shieldedChecks : []),
    ...(selected.kind === 'governed-stablecoin' ? stablecoinChecks : [])];
  require(Array.isArray(evidence.references) && evidence.references.length <= needed.length,
    'expected a bounded list of evidence references');
  const reported = new Map();
  for (const reference of evidence.references) {
    fields(reference,['check','artifactSha256'],'evidence reference');
    require(needed.includes(reference.check),'unrecognized evidence requirement for this policy');
    require(!reported.has(reference.check),'duplicate evidence requirement');
    require(fingerprint(reference.artifactSha256),'invalid evidence artifact digest');
    reported.set(reference.check,reference.artifactSha256);
  }
  const missing = needed.filter(check => !reported.has(check));
  return {
    version:1,
    scope:selected,
    state:'disabled',
    referencesComplete:missing.length === 0,
    independentVerification:false,
    activationAuthorized:false,
    publicFallback:false,
    executionAvailable:false,
    note:'Reference coverage only. This tool does not read artifacts, verify signatures, prove reserves or validate cryptography.',
    missing,
    references:needed.filter(check=>reported.has(check)).map(check=>({check,artifactSha256:reported.get(check)})),
  };
}
