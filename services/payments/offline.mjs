// Native devnet transfers only. Keep the authorization as the exact chain
// envelope so an offline verifier need not trust a second set of display fields.
import {
  NETWORK, address, decodeAddress, formatTLV, integer, parseTLV, payload,
  txId, verifyEnvelope
} from '../../packages/sdk/index.ts';

const CACHE = 'talva/transfer-context/v1';
const TTL = 900; // Blocks, with no wall-clock assumption.
const CAP = 1_000_000_000n * 10n ** 18n;
const GAS = 100_000n;
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function context(encoded, genesis) {
  check(typeof encoded === 'string' && encoded.length <= 512, 'invalid context size');
  const fields = JSON.parse(encoded);
  check(Array.isArray(fields) && fields.length === 7 && JSON.stringify(fields) === encoded,
    'invalid or noncanonical context');
  const [version, network, pin, sender, nonce, balance, height] = fields;
  check(version === CACHE && network === NETWORK && typeof pin === 'string' &&
    /^[0-9a-f]{64}$/.test(pin) && pin === genesis, 'wrong context or genesis');
  check(Number.isSafeInteger(height) && height > 0 && height <= Number.MAX_SAFE_INTEGER - TTL,
    'invalid cached block height');
  check(integer(nonce) !== '0' && BigInt(nonce) < (1n << 64n) - 1n &&
    BigInt(integer(balance, 256)) <= CAP, 'invalid cached account');
  return {sender: decodeAddress(sender), nonce, balance, height, expiry: String(height + TTL)};
}

// Unsigned context. Keep the snapshot private because it includes the balance.
// It does not reserve TLV. Review every term before native approval.
export async function prepareOffline(client, sender) {
  const id = decodeAddress(sender);
  const before = await client.status();
  const account = await client.account(id);
  const after = await client.status();
  check(before.genesis === client.genesis && after.genesis === client.genesis &&
    before.height === after.height && account.id === id, 'unstable context, prepare again');
  const snapshot = JSON.stringify([CACHE, NETWORK, client.genesis, sender,
    account.nonce, account.balance, after.height]);
  const {expiry} = context(snapshot, client.genesis);
  return {snapshot, height: after.height, nonce: account.nonce, expiry};
}

export function offlineBody(snapshot, {genesis, sender: expectedSender, recipient, tlv}) {
  const {sender, nonce, balance, expiry} = context(snapshot, genesis);
  check(sender === decodeAddress(expectedSender), 'wrong cached sender');
  const to = decodeAddress(recipient);
  const value = parseTLV(tlv);
  check(to !== sender && value !== '0', 'positive transfer to another account required');
  check(BigInt(balance) >= BigInt(value) + GAS, 'insufficient cached balance for amount and maximum fee');
  return payload({kind: 'transfer', genesis, sender, nonce, expiry, to, value});
}

// The recipient supplies their own expected addresses, amount and genesis.
// Never extract these expectations from the transferred file.
export function verifyOffline(wire, {genesis, sender, recipient, tlv}) {
  check(typeof wire === 'string' && wire.length <= 12_000, 'invalid transfer size');
  const b = verifyEnvelope(wire);
  check(b[4] === genesis && b[5] === 'transfer' && b[6] === decodeAddress(sender) && b[6] !== b[12] &&
    b[12] === decodeAddress(recipient) && b[13] === parseTLV(tlv) &&
    BigInt(b[13]) <= CAP && b[10] !== '0' && BigInt(b[10]) < (1n << 64n) - 1n &&
    BigInt(b[11]) <= BigInt(Number.MAX_SAFE_INTEGER) &&
    b[15] === String(GAS) && b[16] === '1' && b[17] === '0' && b[18] === '',
    'unexpected sender, recipient, amount, genesis or transfer terms');
  return {
    state: 'signed-unsettled', network: NETWORK, genesis, txId: txId(wire),
    sender: address(b[6]), recipient, tlv: formatTLV(b[13]), nonce: b[10],
    expiry: b[11], maxFeeAtlv: b[15], feeAtlv: String(21_000 + 4 * wire.length)
  };
}

function observed(payment, receipt, height) {
  const sender = decodeAddress(payment.sender);
  check(receipt?.txId === payment.txId && receipt.kind === 'transfer' &&
    receipt.sender === sender && receipt.payer === sender &&
    receipt.to === decodeAddress(payment.recipient) && receipt.value === parseTLV(payment.tlv) &&
    receipt.status === 'success' && Number.isSafeInteger(receipt.height) &&
    receipt.height > 0 && receipt.height <= height && receipt.height <= Number(payment.expiry) &&
    receipt.fee === payment.feeAtlv && receipt.gasUsed === payment.feeAtlv,
    'receipt does not match the signed transfer, reconcile manually');
  return {...payment, state: 'node-observed', assurance: 'trusted-node-only', receiptHeight: receipt.height};
}

async function head(client, payment, floor = 1) {
  const current = await client.status();
  check(current.genesis === payment.genesis && client.genesis === payment.genesis &&
    Number.isSafeInteger(current.height) && current.height >= floor, 'different chain, invalid or regressed height');
  return current.height;
}

// status is read-only. Reconcile the exact tx ID before checking whether a
// new submission could still land. A late lookup may find a timely receipt.
export async function reconcileOffline(client, wire, expected, submission) {
  const payment = verifyOffline(wire, expected);
  if (submission !== undefined) {
    check(submission?.txId === payment.txId && typeof submission.reserve === 'function',
      'confirm the exact verified transaction ID before submitting');
  }
  const first = await head(client, payment);
  let receipt, missing = false;
  try {
    receipt = await client.get('/v1/receipts/' + payment.txId);
  } catch (e) {
    if (e.status !== 404) throw e;
    missing = true;
  }
  const height = await head(client, payment, first);
  if (!missing) return observed(payment, receipt, height);
  if (height >= Number(payment.expiry)) return {...payment, state: 'expired-unresolved'};
  const sender = decodeAddress(payment.sender);
  const account = await client.account(sender);
  check(account.id === sender, 'wrong payer account');
  if (account.nonce !== payment.nonce) return {...payment, state: 'nonce-unresolved'};
  if (!submission) return {...payment, state: 'unconfirmed'};
  const recipient = decodeAddress(payment.recipient);
  check((await client.account(recipient)).id === recipient, 'wrong recipient account');
  check(BigInt(integer(account.balance, 256)) >= BigInt(parseTLV(payment.tlv)) + GAS,
    'insufficient current balance');
  const latest = await head(client, payment, height);
  if (latest >= Number(payment.expiry)) return {...payment, state: 'expired-unresolved'};
  check(Number(payment.expiry) <= latest + 1000, 'transfer outside the allowed height window');
  // Persist the attempt before any broadcast. Never retry after a lost reply.
  check(await submission.reserve(payment.txId) === true, 'submission was not reserved');
  try {
    receipt = await client.submit(wire);
    return observed(payment, receipt, await head(client, payment, latest));
  } catch {
    return {...payment, state: 'submission-unknown'};
  }
}
