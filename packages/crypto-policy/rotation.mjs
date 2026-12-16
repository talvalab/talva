// Offline design rehearsal only. This domain has no transaction or validator route.
import {createHash, generateKeyPairSync, KeyObject, sign, verify} from 'node:crypto';
import {accountId, CHAIN_ID, integer, NETWORK} from '../sdk/index.ts';

export const suite = 'ml-dsa-65';
const domain = 'TALVA/lab/account-rotation/v1\0';
const height = x => Number.isSafeInteger(x) && x > 0;
function check(valid, message) {
  if (!valid) throw Error(message);
}

function publicHex(key) {
  check(key instanceof KeyObject && key.type === 'public' && key.asymmetricKeyType === suite,
    'Expected a public ML-DSA-65 key');
  const raw = key.export({format:'raw-public'});
  check(raw.length === 1952, 'Unexpected public key size');
  return raw.toString('hex');
}

function fingerprint(version, key) {
  return createHash('sha256').update('TALVA/lab/key-policy/v1\0')
    .update(JSON.stringify([suite, version, key])).digest('hex');
}

// "account" must come from the independent prior snapshot, never from the applicant.
// This experiment covers the first rotation only. It cannot recover lost authority.
export function rotationBytes(account, next) {
  check(account.version === 1 && next.version === 2 && account.suite === suite && next.suite === suite,
    'Unsupported suite or key version');
  check(typeof account.genesis === 'string' && /^[0-9a-f]{64}$/.test(account.genesis),
    'Expected a genesis fingerprint');
  const previous = publicHex(account.key), target = publicHex(next.key);
  check(account.id === accountId(previous), 'Previous key does not own this v1 identity');
  check(previous !== target, 'Expected a distinct replacement key');
  check(height(next.activation) && height(next.expiry) && next.expiry >= next.activation,
    'Invalid activation window');
  const nonce = integer(account.nonce);
  check(BigInt(nonce) < (1n << 64n) - 1n, 'Nonce exhausted');
  return Buffer.from(domain + JSON.stringify([
    NETWORK, CHAIN_ID, account.genesis, account.id, nonce,
    account.version, fingerprint(account.version, previous),
    next.version, fingerprint(next.version, target),
    next.activation, next.expiry
  ]));
}

export function rehearse(account, next, signatures, atHeight) {
  check(account.compromised === false, 'Sole authority lost or untrusted. Require prior independent recovery');
  check(account.openVault === false, 'Resolve the outstanding vault first');
  const bytes = rotationBytes(account, next);
  check(height(atHeight) && atHeight <= next.expiry, 'Invalid or expired rehearsal height');
  check(Array.isArray(signatures) && signatures.length === 2 &&
    [0, 1].every(i => Buffer.isBuffer(signatures[i]) && signatures[i].length === 3309),
    'Expected two complete ML-DSA-65 signatures');
  check(verify(null, bytes, account.key, signatures[0]) && verify(null, bytes, next.key, signatures[1]),
    'Both the prior authorization and proof of the replacement key are required');
  if (atHeight < next.activation) return {phase:'waiting', snapshot:account};
  // Keep the stable account ID. The actual v1 network binds IDs to keys and
  // cannot apply this snapshot. It deliberately stays in this local model.
  return {phase:'simulated', snapshot:{...account, key:next.key, version:next.version,
    nonce:(BigInt(account.nonce) + 1n).toString()}};
}

// Disposable fixture keys exist only in this process. No external signing input.
export function sample() {
  const old = generateKeyPairSync(suite), replacement = generateKeyPairSync(suite);
  const account = {id:accountId(publicHex(old.publicKey)), genesis:'a'.repeat(64), nonce:'7',
    suite, version:1, key:old.publicKey, compromised:false, openVault:false};
  const next = {suite, version:2, key:replacement.publicKey, activation:100, expiry:120};
  const bytes = rotationBytes(account, next);
  const signatures = [old, replacement].map(pair => sign(null, bytes, pair.privateKey));
  return {account, next, signatures};
}
