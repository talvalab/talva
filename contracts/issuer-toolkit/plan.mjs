import { createHash } from 'node:crypto';
import { getCreateAddress } from 'ethers';
import { compile } from '../compile.mjs';
import { action, issuerMessage, prepare } from '../issuer/codec.mjs';

const NETWORK = 'talva-devnet-1';
const CHAIN = 771811;
const ZERO = '0'.repeat(64);
const CAP = '1000000000000000';
const META = Object.freeze({ name:'Talva Test USD', symbol:'TTUSD', decimals:6, outstandingCapBaseUnits:CAP });
const SOURCE = '85211276254ee027cff7e04cebd318b83a1f6063e91ecffea7963e6576770bb7';
const DOMAIN = 'TALVA/issuer-toolkit/deployment/v1\0';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex32 = x => typeof x === 'string' && x.length === 64 && /^[a-f0-9]{64}$/.test(x) && x !== ZERO;
const uint = x => typeof x === 'string' && x.length <= 78 && /^(0|[1-9][0-9]*)$/.test(x) && BigInt(x).toString() === x && BigInt(x) < 2n**256n;
const safeHeight = x => Number.isSafeInteger(x) && x >= 0;
const handle = x => '0x' + x.slice(-40);

function check(test, reason) {
  if (!test) throw new Error('issuer toolkit: ' + reason);
}
function fields(object, keys) {
  check(object && typeof object === 'object' && !Array.isArray(object) &&
    Object.keys(object).length === keys.length && keys.every(k => Object.hasOwn(object, k)), 'unexpected input fields');
}
function terms(meta) {
  fields(meta, Object.keys(META));
  check(Object.keys(META).every(k => meta[k] === META[k]), 'unsupported metadata or supply cap');
}
function identity(input, trustedGenesis) {
  check(hex32(trustedGenesis) && input.genesis === trustedGenesis &&
        input.network === NETWORK && input.chainId === CHAIN, 'wrong or unpinned development chain');
}
function principals(ids) {
  check(Array.isArray(ids) && ids.length === 3 && ids.every(hex32) &&
    new Set(ids.map(handle)).size === 3 && ids.every(x => !x.endsWith('0'.repeat(40))), 'three distinct issuer identities required');
  return ids.map(handle);
}

let compiled;
function artifact() {
  if (!compiled) {
    compiled = compile();
    check(compiled.sourceHash === SOURCE && compiled.devnetOnly === true &&
      JSON.stringify(compiled.immutableReferences) === '{"18":[{"length":32,"start":706},{"length":32,"start":2735}],"20":[{"length":32,"start":764},{"length":32,"start":2769}]}',
    'issuer build changed; review before extending toolkit');
  }
  return compiled;
}

function exactRuntime(a, genesis) {
  const code = Buffer.from(a.runtimeTemplate, 'hex');
  // Declaration 18 = genesis; declaration 20 = metadataHash in this pinned source/build.
  // An isolated deployment test checks these offsets against actual constructor output.
  for (const [field, value] of [['18',genesis],['20',a.metadataHash]]) {
    for (const { start, length } of a.immutableReferences[field]) {
      check(start+length <= code.length && code.subarray(start,start+length).equals(Buffer.alloc(length)), 'runtime offsets mismatch');
      Buffer.from(value, 'hex').copy(code, start);
    }
  }
  return code;
}

export function planDeployment(request, trustedGenesis) {
  fields(request, ['network','chainId','genesis','deployerId','deployerNonce','governorIds','metadata']);
  identity(request, trustedGenesis);
  terms(request.metadata);
  const governors = principals(request.governorIds);
  check(hex32(request.deployerId) && !request.deployerId.endsWith('0'.repeat(40)) &&
        uint(request.deployerNonce) && BigInt(request.deployerNonce) < 2n**64n-1n, 'invalid deployer or nonce');
  const a = artifact();
  const token = getCreateAddress({from:handle(request.deployerId), nonce:BigInt(request.deployerNonce)}).toLowerCase();
  const plan = {
    version:1, purpose:'devnet-only-unsigned-deployment', network:NETWORK, chainId:CHAIN, genesis:trustedGenesis,
    token, deployerId:request.deployerId, deployerNonce:request.deployerNonce, governorIds:[...request.governorIds], threshold:'2-of-3',
    metadata:{...META}, metadataHash:a.metadataHash, sourceHash:a.sourceHash,
    runtimeSha256:hash(exactRuntime(a,trustedGenesis)), initialSupplyBaseUnits:'0',
    unsigned:{ kind:'evm-create', sender:request.deployerId, nonce:request.deployerNonce,
      to:'', value:'0', data:prepare(a,trustedGenesis,governors).deploy.slice(2) }
  };
  return { ...plan, approvalFingerprint:hash(DOMAIN+JSON.stringify(plan)) };
}

function normalizeDeployment(plan, trustedGenesis) {
  const canonical = planDeployment({
    network:plan.network,chainId:plan.chainId,genesis:plan.genesis,deployerId:plan.deployerId,
    deployerNonce:plan.deployerNonce,governorIds:plan.governorIds,metadata:plan.metadata,
  }, trustedGenesis);
  check(JSON.stringify(plan) === JSON.stringify(canonical), 'reviewed deployment plan was altered or noncanonical');
  return canonical;
}

/**
 * A local operator snapshot should contain matching-height trusted finalized data.
 * This verifies bytes and identity against a previously reviewed plan. It cannot
 * prove provenance/finality of the caller's snapshot, issuer business identity, or backing.
 */
export function checkToken(plan, snapshot, trustedGenesis) {
  const checked = normalizeDeployment(plan, trustedGenesis);
  identity(snapshot, trustedGenesis);
  const a = artifact();
  const expected = exactRuntime(a,trustedGenesis).toString('hex');
  check(snapshot.token === checked.token && snapshot.runtimeCode === '0x'+expected, 'token address or immutable runtime mismatch');
  terms(snapshot.metadata);
  check(snapshot.metadataHash === checked.metadataHash && safeHeight(snapshot.height) &&
    hex32(snapshot.deploymentTxId) && snapshot.deploymentSender === checked.deployerId && snapshot.deploymentContractAddress === checked.token,
  'metadata or deployment receipt identity mismatch');
  check(snapshot.deploymentReceiptStatus === 'success' && snapshot.deploymentReceiptKind === 'evm-create' &&
    safeHeight(snapshot.deploymentHeight) && snapshot.deploymentHeight > 0 && snapshot.deploymentHeight <= snapshot.height,
  'missing matching observed deployment receipt');
  const governors = principals(snapshot.governorIds);
  check(snapshot.governorIds.every((x,i) => x === checked.governorIds[i]), 'governor set changed; separate review required');
  check(uint(snapshot.supplyBaseUnits) && BigInt(snapshot.supplyBaseUnits) <= BigInt(CAP) &&
    uint(snapshot.issuerNonce), 'invalid observed supply or issuer nonce');
  return { checked, governors };
}

/**
 * Create the exact threshold approval payload. No private keys are accepted,
 * no signing or transaction submission is performed.
 */
export function previewMint(plan, snapshot, request, trustedGenesis) {
  fields(request,['recipientId','amountBaseUnits','expiry']);
  const { checked,governors } = checkToken(plan,snapshot,trustedGenesis);
  check(hex32(request.recipientId) && !request.recipientId.endsWith('0'.repeat(40)) &&
    request.recipientId === snapshot.recipientId && snapshot.recipientRegistered === true &&
    snapshot.recipientEligible === true && snapshot.paused === false, 'recipient unavailable or not eligible in reviewed snapshot');
  check(uint(request.amountBaseUnits) && BigInt(request.amountBaseUnits) > 0n, 'invalid mint amount');
  const supplyAfter = BigInt(snapshot.supplyBaseUnits)+BigInt(request.amountBaseUnits);
  check(supplyAfter <= BigInt(CAP), 'mint exceeds outstanding supply cap');
  check(safeHeight(request.expiry) && request.expiry > snapshot.height && request.expiry - snapshot.height <= 1000,
    'expiry outside the approval window');
  const digest = prepare(artifact(),trustedGenesis,governors).digest(checked.token,snapshot.issuerNonce,action.mint,
    handle(request.recipientId),request.amountBaseUnits,request.expiry);
  return {
    purpose:'devnet-only-unsigned-mint-review', network:NETWORK, chainId:CHAIN, genesis:trustedGenesis,
    token:checked.token, deploymentTxId:snapshot.deploymentTxId, runtimeSha256:checked.runtimeSha256,
    approvalFingerprint:checked.approvalFingerprint, symbol:checked.metadata.symbol, decimals:checked.metadata.decimals,
    action:'mint', recipientId:request.recipientId, recipientHandle:handle(request.recipientId),
    amountBaseUnits:request.amountBaseUnits, observedOutstandingSupplyBaseUnits:snapshot.supplyBaseUnits,
    projectedOutstandingSupplyBaseUnits:supplyAfter.toString(), outstandingCapBaseUnits:CAP,
    observedHeight:snapshot.height, issuerNonce:snapshot.issuerNonce, expiry:request.expiry,
    digest, signingBytesHex:issuerMessage(digest).toString('hex'), governorIds:[...checked.governorIds],
    approvalSlotsRequired:2, signatures:[], assurance:'matches-supplied-trusted-node-snapshot-only',
    signingOrSubmissionPerformed:false
  };
}
