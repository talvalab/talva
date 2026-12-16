import { setTimeout as sleep } from 'node:timers/promises';
import { Devnet, NETWORK, address, devKey, parseTLV, signDev } from '../../packages/sdk/index.ts';
import { prepareOffline, offlineBody, reconcileOffline, verifyOffline } from './offline.mjs';
import { OfflineJournal } from './offline-journal.mjs';

function check(ok, message) {
  if (!ok) throw Error(message);
}

// Two throwaway SDK identities. The signer takes no RPC client or external key.
function makePayment(payer, snapshot, expected) {
  const body = offlineBody(snapshot, expected);
  const wire = signDev(payer, body);
  return {wire, review: verifyOffline(wire, expected)};
}

function terms(genesis, payer, payee) {
  return {genesis, sender: address(payer.id), recipient: address(payee.id), tlv: '0.125000000000000001'};
}

export async function disconnectedDemo() {
  const payer = devKey(), payee = devKey();
  const expected = terms('a'.repeat(64), payer, payee);
  const fixture = {
    genesis: expected.genesis,
    status: async () => ({genesis: expected.genesis, height: 100}),
    account: async () => ({id: payer.id, nonce: '1', balance: parseTLV('1')})
  };
  const {snapshot} = await prepareOffline(fixture, expected.sender);
  const {wire, review} = makePayment(payer, snapshot, expected);
  const journal = new OfflineJournal(':memory:');
  try {
    const first = journal.receive(wire, expected);
    const second = journal.receive(wire, expected);
    check(first.recordedNow && !second.recordedNow, 'Duplicate check failed');
    return {
      mode: 'Generated identities and synthetic account context. No RPC or settlement.',
      signature: 'ML-DSA-65', ...review, duplicateRecordedAgain: second.recordedNow
    };
  } finally { journal.close(); }
}

// Use only with the isolated local four-process devnet. Verify all endpoints
// and their common pin before spending two fresh registration grants.
export async function liveDemo(genesis, rpc, journal) {
  const primary = await Devnet.connect(rpc, genesis);
  const port = Number(new URL(primary.base).port);
  const peers = await Promise.all([0, 10, 20, 30].map(offset =>
    Devnet.connect('http://127.0.0.1:' + (port + offset), genesis)));
  const payer = devKey(), payee = devKey();
  const expected = terms(genesis, payer, payee);
  for (const identity of [payer, payee]) {
    const r = await primary.sendDev(identity, {kind:'register'});
    check(r.status === 'success', 'Registration failed');
  }
  const before = await primary.account(payee.id);
  const {snapshot} = await prepareOffline(primary, expected.sender);
  const {wire, review} = makePayment(payer, snapshot, expected);
  const saved = journal.receive(wire, expected);
  check(saved.recordedNow && !journal.receive(wire, expected).recordedNow, 'Duplicate check failed');
  const pending = await reconcileOffline(primary, wire, expected);
  check(pending.state === 'unconfirmed', 'Unexpected pre-submission state');
  const payerBefore = await primary.account(payer.id);
  const receipt = await journal.submit(primary, wire, expected, review.txId);
  check(receipt.state === 'node-observed', 'Do not retry. Look up ' + review.txId);
  const summaries = await Promise.all(peers.map(async peer => {
    const deadline = Date.now() + 15000;
    while ((await peer.status()).height < receipt.receiptHeight) {
      check(Date.now() < deadline, 'Peer did not advance. Check ' + review.txId);
      await sleep(150);
    }
    const result = await reconcileOffline(peer, wire, expected);
    const credited = await peer.account(payee.id);
    const debited = await peer.account(payer.id);
    check(result.state === 'node-observed' && result.receiptHeight === receipt.receiptHeight &&
      result.txId === review.txId && BigInt(credited.balance) - BigInt(before.balance) === BigInt(parseTLV(expected.tlv)) &&
      BigInt(payerBefore.balance) - BigInt(debited.balance) === BigInt(parseTLV(expected.tlv)) + BigInt(review.feeAtlv) &&
      BigInt(debited.nonce) === BigInt(payerBefore.nonce) + 1n, 'Receipt or account delta differs for ' + review.txId);
    return result.receiptHeight;
  }));
  return {
    network: NETWORK, mode: 'Four cohosted loopback nodes. The signing step uses no RPC. Registration costs extra.',
    offlineState: review.state, beforeSubmit: pending.state, ...receipt, matchingNodes: summaries.length,
    duplicateRecordedAgain: false, checkedSenderDebitAndRecipientCredit: true
  };
}
