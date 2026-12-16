import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Merchant } from './index.mjs';
import { signInvoice, verifyInvoice, openSignedInvoice, bindSignedCheckout, settleSignedCheckout } from './signed-invoice.mjs';

const h = c => c.repeat(64), token = c => '0x' + c.repeat(40);
const keys = generateKeyPairSync('ml-dsa-65');
const stranger = generateKeyPairSync('ml-dsa-65');
const request = { id:h('1'), genesis:h('2'), token:token('3'), payer:h('4'), recipient:h('5'), amount:'123', expiry:10 };
const policy = { publicKey:keys.publicKey, genesis:request.genesis, token:request.token, recipient:request.recipient, label:'Pinned test merchant' };
const issue = (terms = request, chosen = keys) => signInvoice({ ...chosen, request:terms, issued:6 });
const packet = issue();
const review = { expectedId:request.id, head:7 };

test('exact signed request is reviewable only under the pinned identity and allowed height', () => {
  const approved = verifyInvoice(packet, policy, review);
  assert.deepEqual(approved.request, { network:'talva-devnet-1', chain:'771811', ...request });
  assert.equal(approved.merchantLabel, policy.label);
  for (const bad of [{ ...review, head:5 }, { ...review, head:10 }, { ...review, expectedId:h('a') }]) {
    assert.throws(() => verifyInvoice(packet, policy, bad));
  }
  for (const changed of [{ genesis:h('a') }, { token:token('a') }, { recipient:h('a') }]) {
    assert.throws(() => verifyInvoice(issue({ ...request, ...changed }), policy, review));
  }
  assert.throws(() => verifyInvoice(issue(request, stranger), policy, review));
  assert.throws(() => issue({ ...request, amount:'123\n' }));
  assert.throws(() => signInvoice({ privateKey:keys.privateKey, publicKey:stranger.publicKey, request, issued:6 }));
});

test('edited fields, encoding, and signature cannot pass review', () => {
  for (const body of [
    packet.body.replace('amount=123', 'amount=124'),
    packet.body.replace(request.recipient, h('9')),
    packet.body.replace('talva-devnet-1', 'wrong-network'),
    packet.body.replace('771811', '771812'),
    packet.body.replace('expiry=10', 'expiry=11'),
    ' ' + packet.body,
  ]) assert.throws(() => verifyInvoice({ ...packet, body }, policy, review));
  assert.throws(() => verifyInvoice({ ...packet, signature:packet.signature + '\n' }, policy, review));
  assert.throws(() => verifyInvoice({ ...packet, signature:'00'.repeat(3309) }, policy, review));
  assert.throws(() => verifyInvoice({ ...packet, merchantLabel:'Unverified alternate name' }, policy, review));
});

const txId = h('6');
const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const addressTopic = id => '0x' + '0'.repeat(24) + id.slice(-40);
const receipt = {txId,height:8,sender:request.payer,to:request.token,value:'0',kind:'evm-call',status:'success',
  logs:[{address:request.token,topics:[topic,addressTopic(request.payer),addressTopic(request.recipient)],
    data:'0x' + '7b'.padStart(64,'0')}]};
const evidence = { genesis:request.genesis, head:9, receipt };

test('durable checkout binding, honest unknown status, and only one node-observed credit', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'talva-invoice-test-'));
  t.after(() => rmSync(dir,{ recursive:true, force:true }));
  const path = join(dir, 'merchant.sqlite');
  let merchant = new Merchant(path);
  try {
    assert.throws(() => bindSignedCheckout(merchant, packet, policy, { ...review, txId }), /before checkout/);
    openSignedInvoice(merchant, packet, policy, review);
    bindSignedCheckout(merchant, packet, policy, { ...review, txId });
    bindSignedCheckout(merchant, packet, policy, { ...review, txId });
    assert.throws(() => bindSignedCheckout(merchant, packet, policy, { ...review, txId:h('7') }));
    const otherId = h('8');
    const other = issue({ ...request, id:otherId });
    openSignedInvoice(merchant, other, policy, { ...review, expectedId:otherId });
    assert.throws(() => bindSignedCheckout(merchant, other, policy, { ...review, expectedId:otherId, txId }));
    merchant.close();
    merchant = new Merchant(path);
    let result = await settleSignedCheckout(merchant, policy, request.id, async () => ({ ...evidence, receipt:null }));
    assert.equal(result.state, 'unknown');
    assert.equal(merchant.get(request.id).state, 'pending');
    for (const bad of [{ ...evidence, genesis:h('a') }, { ...evidence, receipt:{ ...receipt, txId:h('a') } },
      { ...evidence, receipt:{ ...receipt, logs:[] } }]) {
      await assert.rejects(settleSignedCheckout(merchant, policy, request.id, async () => bad));
    }
    assert.equal(merchant.db.prepare('SELECT COUNT(*) n FROM outbox').get().n, 0);
    for (let i=0; i<2; i++) {
      result = await settleSignedCheckout(merchant, policy, request.id, async observedId => {
        assert.equal(observedId, txId);
        return evidence;
      });
      assert.deepEqual(result, { state:'node-confirmed', assurance:'trusted-node-only',
        independentProof:false, invoiceId:request.id, txId, height:8 });
    }
    assert.equal(merchant.db.prepare('SELECT COUNT(*) n FROM outbox').get().n, 1);
  } finally { merchant.close(); }
});

test('signed lifecycle is separate from unsigned checkout and has one durable final status', async () => {
  const merchant = new Merchant();
  try {
    openSignedInvoice(merchant, packet, policy, review);
    assert.equal(merchant.get(request.id).state, 'pending');
    assert.throws(() => merchant.open(request, review.head));
    assert.throws(() => merchant.settle(request.id, evidence));
    bindSignedCheckout(merchant, packet, policy, {expectedId:request.id, txId});
    assert.throws(() => openSignedInvoice(merchant, packet, policy, review));
    assert.throws(() => merchant.settle(request.id, evidence));
    const other = {...request,id:h('a')};
    merchant.open(other, review.head);
    assert.throws(() => openSignedInvoice(merchant,issue(other),policy,{expectedId:other.id,head:7}));
    assert.throws(() => merchant.settle(other.id, evidence));
    const result = await settleSignedCheckout(merchant,policy,request.id,async()=>evidence);
    assert.equal(result.state,'node-confirmed');
    assert.equal(merchant.get(request.id).state,'finalized');
    assert.throws(() => openSignedInvoice(merchant,packet,policy,review));
    assert.throws(() => bindSignedCheckout(merchant,packet,policy,{expectedId:request.id,txId}));
    assert.equal(merchant.get(other.id).state,'pending');
    assert.equal(merchant.db.prepare('SELECT count(*) AS n FROM outbox').get().n,1);
  } finally { merchant.close(); }
});
