// Single-use paper intents. Never accepts an SDK transaction, arbitrary message,
// conventional signature or network endpoint. Restart invalidates pending intents.
import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';
import {accountId, NETWORK, CHAIN_ID} from '../../packages/sdk/index.ts';

const TTL = 120_000;
const MAX_PER_SESSION = 32;
const MAX_PENDING = 2048;
const HASH = /^[0-9a-f]{64}$/;
const SPKI = Buffer.from('308207b2300b0609608648016503040312038207a100', 'hex');
const hash = s => createHash('sha256').update(s).digest('hex');
const matches = (s, re) => typeof s === 'string' && re.test(s);
function check(ok, why = 'Invalid paper request') {
  if (!ok) throw new Error(why);
}

export function paperOrigin(origin) {
  check(matches(origin, /^http:\/\/(localhost|127\.0\.0\.1):[1-9][0-9]{0,4}$/) &&
    new URL(origin).origin === origin, 'Explicit local paper origin required');
  return origin;
}

function exact(obj, names) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === names.length && names.every(n => Object.hasOwn(obj, n)),
    'Unexpected paper fields');
}

// Independent validation by both the signer and verifier. Preserve all decimal
// digits as supplied; no floating-point, locale conversion or hidden defaults.
function amount(s) {
  check(matches(s, /^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,2})?$/) && /[1-9]/.test(s),
    'Positive decimal with up to two places required');
  return s;
}

function intent(action, account, terms) {
  if (action === 'login') {
    exact(terms, []);
    check(account === '', 'Login identity comes from the proof');
    return {};
  }
  check(matches(account, HASH), 'Full paper account required');
  if (action === 'order') {
    exact(terms, ['side', 'type', 'price', 'quantity']);
    const {side, type, price, quantity} = terms;
    check(['buy','sell'].includes(side) && ['limit','ioc'].includes(type), 'Unknown paper order type');
    return {side, type, price: amount(price), quantity: amount(quantity)};
  }
  check(action === 'cancel', 'Unsupported paper action');
  exact(terms, ['id']);
  check(matches(terms.id, /^o[1-9][0-9]{0,5}$/) && Number(terms.id.slice(1)) <= 100_000,
    'Invalid paper order ID');
  return {id: terms.id};
}

function sessionHash(session) {
  check(matches(session, HASH), 'Paper session required');
  return hash('TALVA/paper-session/v1\0' + session);
}

function canonical({action, account, terms, sessionHash, nonce, issuedAt, expiresAt}, origin) {
  check(matches(sessionHash, HASH) && matches(nonce, HASH), 'Invalid paper binding');
  check(Number.isSafeInteger(issuedAt) && issuedAt >= 0 && Number.isSafeInteger(expiresAt) &&
    expiresAt === issuedAt + TTL, 'Invalid paper expiry');
  return Object.freeze({
    domain: 'TALVA/paper-market/v1', network: NETWORK, chain: CHAIN_ID,
    origin: paperOrigin(origin), pair: 'TLV/TTUSD', feeBps: 0,
    action, account, terms: Object.freeze(intent(action, account, terms)),
    sessionHash, nonce, issuedAt, expiresAt
  });
}

function encode(request) {
  return 'TPM1.' + Buffer.from(JSON.stringify(request)).toString('base64url');
}

export function inspectChallenge(challenge, origin) {
  check(matches(challenge, /^TPM1\.[A-Za-z0-9_-]{1,1536}$/), 'Expected a paper market challenge');
  const raw = JSON.parse(Buffer.from(challenge.slice(5), 'base64url').toString());
  const request = canonical(raw, origin);
  // Byte equality also rejects extra or duplicate fields, escaped variants,
  // mismatched origins / networks, noncanonical base64, and hidden terms.
  check(encode(request) === challenge, 'Wrong audience or noncanonical paper request');
  const now = Date.now();
  check(request.issuedAt <= now && now < request.expiresAt, 'Expired or future paper request');
  return request;
}

// Bind the actual identity even at login, before the browser knows its ID.
export function transcript(challenge, account) {
  return Buffer.from('TALVA/paper-proof/v1\0' + account + '\0' + challenge);
}

function verifyProof(challenge, proof, expected) {
  check(matches(proof, /^TPP1\.[A-Za-z0-9_-]{7015}$/), 'Malformed paper proof');
  const bytes = Buffer.from(proof.slice(5), 'base64url');
  check(bytes.length === 1952 + 3309 && bytes.toString('base64url') === proof.slice(5));
  const raw = bytes.subarray(0, 1952);
  const account = accountId(raw.toString('hex'));
  check(!expected || expected === account, 'Different paper wallet');
  const key = createPublicKey({key: Buffer.concat([SPKI, raw]), type: 'spki', format: 'der'});
  check(key.asymmetricKeyType === 'ml-dsa-65' &&
    verify(null, transcript(challenge, account), key, bytes.subarray(1952)), 'Invalid paper signature');
  return account;
}

export class PaperAuth {
  #origin;
  #pending = new Map();

  constructor({origin}) {
    this.#origin = paperOrigin(origin);
  }

  issue({action, account = '', terms = {}, session}) {
    const issuedAt = Date.now();
    const binding = sessionHash(session);
    let count = 0;
    for (const [digest, entry] of this.#pending) {
      if (entry.expiresAt <= issuedAt) this.#pending.delete(digest);
      else if (entry.binding === binding) count++;
    }
    check(count < MAX_PER_SESSION && this.#pending.size < MAX_PENDING, 'Too many pending paper requests');
    const expiresAt = issuedAt + TTL;
    const challenge = encode(canonical({
      action, account, terms, sessionHash: binding, nonce: randomBytes(32).toString('hex'), issuedAt, expiresAt
    }, this.#origin));
    this.#pending.set(hash(challenge), {binding, expiresAt});
    return challenge;
  }

  consume({challenge, proof, session}) {
    const request = inspectChallenge(challenge, this.#origin);
    const digest = hash(challenge);
    check(this.#pending.get(digest)?.binding === sessionHash(session), 'Unknown or already used paper request');
    const account = verifyProof(challenge, proof, request.account);
    // Synchronous verify + delete, before any caller can mutate a book.
    check(this.#pending.delete(digest) && Date.now() < request.expiresAt, 'Paper request expired');
    return Object.freeze({action: request.action, account, terms: request.terms});
  }
}
