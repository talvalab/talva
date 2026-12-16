import { createHash, sign, verify } from 'node:crypto';
import { atomic, link, parse } from './index.mjs';

const VERSION = 'talva-signed-invoice/v1';
const DOMAIN = 'TALVA/pay/signed-invoice/v1\0';
const hex32 = /^[0-9a-f]{64}$/;
const signatureHex = /^[0-9a-f]{6618}$/;
const height = x => Number.isSafeInteger(x) && x >= 0;
const isHash = x => typeof x === 'string' && x.length === 64 && hex32.test(x);

function check(ok, reason) {
  if (!ok) throw new Error('invoice: ' + reason);
}

export function merchantFingerprint(publicKey) {
  check(publicKey?.type === 'public' && publicKey.asymmetricKeyType === 'ml-dsa-65', 'ML-DSA-65 public key required');
  return createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
}

function encode(scope, issued, uri) {
  return JSON.stringify([VERSION, scope, issued, uri]);
}

function signatureInput(body) {
  return Buffer.from(DOMAIN + body, 'utf8');
}

function readBody(body) {
  check(typeof body === 'string' && body.length <= 800, 'invalid body length');
  let fields;
  try { fields = JSON.parse(body); } catch { throw new Error('invoice: invalid encoding'); }
  check(Array.isArray(fields) && fields.length === 4, 'invalid fields');
  const [version, scope, issued, uri] = fields;
  check(version === VERSION && isHash(scope) && height(issued) && typeof uri === 'string' &&
        encode(scope, issued, uri) === body, 'noncanonical body');
  const request = parse(uri);
  check([request.id, request.genesis, request.payer, request.recipient].every(isHash) &&
        request.token.length === 42 && BigInt(request.amount).toString() === request.amount, 'invalid payment fields');
  check(issued < request.expiry, 'invalid height window');
  return { scope, issued, request };
}

export function signInvoice({ privateKey, publicKey, request, issued }) {
  check(privateKey?.type === 'private' && privateKey.asymmetricKeyType === 'ml-dsa-65', 'ML-DSA-65 invoice key required');
  const body = encode(merchantFingerprint(publicKey), issued, link(request));
  readBody(body);
  const proof = sign(null, signatureInput(body), privateKey);
  check(verify(null, signatureInput(body), publicKey, proof), 'signing key does not match merchant key');
  return Object.freeze({ body, signature: proof.toString('hex') });
}

/**
 * The caller supplies trusted, locally stored policy and expected invoice ID.
 * Network/chain are fixed and authenticated by the existing canonical devnet URI.
 * The label is taken only from the operator's pinned policy, never from the invoice.
 * This prepares a review; it does not sign, submit, or debit a payment.
 */
export function verifyInvoice(packet, policy, { expectedId, head }) {
  check(packet && Object.keys(packet).length === 2 && Object.hasOwn(packet, 'body') &&
        Object.hasOwn(packet, 'signature'), 'invalid package');
  check(typeof packet.signature === 'string' && packet.signature.length === 6618 && signatureHex.test(packet.signature), 'invalid signature format');
  check(isHash(expectedId) && height(head), 'trusted expected ID and height required');
  const { scope, issued, request } = readBody(packet.body);
  check(scope === merchantFingerprint(policy.publicKey), 'merchant key is not pinned');
  check(request.id === expectedId, 'unexpected invoice ID');
  check(request.genesis === policy.genesis && request.token === policy.token &&
        request.recipient === policy.recipient, 'wrong network, asset or merchant recipient');
  check(issued <= head && head < request.expiry, 'outside review window');
  check(verify(null, signatureInput(packet.body), policy.publicKey, Buffer.from(packet.signature, 'hex')), 'invalid signature');
  return Object.freeze({ merchantFingerprint: scope, merchantLabel: policy.label ?? null,
    issued, request: Object.freeze(request) });
}

/**
 * Register the signed request before the payer is offered a send screen.
 * Existing unsigned rows cannot silently change terms at the same ID.
 */
export function openSignedInvoice(merchant, packet, policy, { expectedId, head }) {
  const reviewed = verifyInvoice(packet, policy, { expectedId, head });
  return atomic(merchant.db, () => {
    // The invoice and the reviewed terms become visible together. Never offer
    // a second send screen for an existing ID, even after an interrupted flow.
    check(!merchant.get(expectedId), 'invoice already exists; check status, do not resend');
    merchant.db.prepare('INSERT INTO invoices(id,uri,opened) VALUES(?,?,?)')
      .run(expectedId, link(reviewed.request), head);
    merchant.db.prepare('INSERT INTO signed_invoice_review VALUES(?,?,?)')
      .run(expectedId, packet.body, reviewed.merchantFingerprint);
    return reviewed;
  });
}

/**
 * Private checkout adapter, not an HTTP ingress or wallet debit.
 * Bind even after expiry so an authenticated checkout can recover a timely payment.
 * Ledger independently checks that the receipt was included after open and by expiry.
 */
export function bindSignedCheckout(merchant, packet, policy, { expectedId, txId }) {
  check(isHash(txId) && isHash(expectedId), 'invalid checkout transaction or invoice ID');
  return atomic(merchant.db, () => {
    const opened = merchant.get(expectedId);
    check(opened && opened.state === 'pending', 'invoice must be reviewed and pending before checkout');
    const storedReview = merchant.db.prepare('SELECT body,merchant FROM signed_invoice_review WHERE invoice=?').get(expectedId);
    const reviewed = verifyInvoice(packet, policy, { expectedId, head: opened.opened });
    check(storedReview?.body === packet.body && storedReview?.merchant === reviewed.merchantFingerprint &&
          opened.uri === link(reviewed.request), 'invoice review binding does not match');
    check(!merchant.db.prepare('SELECT 1 FROM invoices WHERE tx=?').get(txId), 'already settled');
    merchant.db.prepare('INSERT INTO signed_checkout(invoice,tx,merchant) VALUES(?,?,?) ON CONFLICT(invoice) DO NOTHING')
      .run(expectedId, txId, reviewed.merchantFingerprint);
    const stored = merchant.db.prepare('SELECT tx,merchant FROM signed_checkout WHERE invoice=?').get(expectedId);
    check(stored.tx === txId && stored.merchant === reviewed.merchantFingerprint, 'checkout already bound');
    return reviewed;
  });
}

/**
 * Invoke only inside an operator's private process with a configured trusted node reader.
 * A successful result means matched against that node, not independent consensus proof.
 * Absence of evidence is never a new submission and never produces fulfillment.
 */
export async function settleSignedCheckout(merchant, policy, invoiceId, readTrustedNode) {
  check(isHash(invoiceId), 'invalid invoice ID');
  const bound = merchant.db.prepare('SELECT tx,merchant FROM signed_checkout WHERE invoice=?').get(invoiceId);
  const invoice = merchant.get(invoiceId);
  check(bound?.merchant === merchantFingerprint(policy.publicKey) && invoice, 'no pinned checkout binding');
  const review = merchant.db.prepare('SELECT merchant,body FROM signed_invoice_review WHERE invoice=?').get(invoiceId);
  check(review?.merchant === bound.merchant, 'missing merchant review');
  const request = parse(invoice.uri);
  const original = readBody(review.body);
  check(original.scope === bound.merchant && original.issued <= invoice.opened &&
        request.id === invoiceId && link(original.request) === invoice.uri, 'original terms do not match');
  check(request.genesis === policy.genesis && request.token === policy.token &&
        request.recipient === policy.recipient, 'checkout no longer matches policy');
  const observed = await readTrustedNode(bound.tx);
  if (observed == null) return Object.freeze({ state: 'unknown', assurance: 'not-verified', invoiceId });
  check(observed.genesis === policy.genesis && height(observed.head), 'wrong or missing node status');
  if (observed.receipt == null) return Object.freeze({ state: 'unknown', assurance: 'not-verified', invoiceId });
  check(observed.receipt.txId === bound.tx, 'unexpected checkout transaction');
  const row = merchant.settleReviewed(invoiceId, observed, review);
  return Object.freeze({ state: row.state === 'finalized' ? 'node-confirmed' : 'node-reported-failed', assurance: 'trusted-node-only',
    independentProof: false, invoiceId, txId: row.tx, height: row.settled });
}
