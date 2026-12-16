// Talva Labs, bounded disposable devnet only. No key files, arbitrary targets or sustained load mode.
import assert from 'node:assert/strict';
import { cpus, platform, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { Devnet, NETWORK, devKey, parseTLV, signDev, txId } from '../packages/sdk/index.ts';

const lanes = 4, cycles = 8, count = lanes * cycles;
const value = parseTLV('0.001');
const modes = {sequential: [], concurrent: []};
const active = new Set();
const roundMs = value => Math.round(value * 1000) / 1000;
const pin = process.env.TALVA_GENESIS;
const origin = process.env.TALVA_RPC ?? 'http://127.0.0.1:18545';

function summary(rows) {
  assert.equal(rows.length, count);
  function ranks(metric) {
    const values = rows.map(row => row[metric]).sort((a, b) => a - b);
    const rank = p => values[Math.ceil(p * values.length) - 1];
    return {p50:rank(.5), p95:rank(.95), p99:rank(.99), max:values.at(-1)};
  }
  return {
    verifiedTransfers: rows.length,
    matchingReceipts: rows.length * lanes,
    primaryMs: ranks('primaryMs'),
    allFourMs: ranks('allFourMs'),
    principalAtlv: String(BigInt(value) * BigInt(rows.length)),
    feesAtlv: String(rows.reduce((n, r) => n + BigInt(r.feeAtlv), 0n)),
    samples: rows
  };
}

async function snapshot(peers, pairs) {
  const views = await Promise.all(peers.map(async peer => {
    const status = await peer.status();
    assert.equal(status.genesis, pin);
    assert(status.height >= 2, 'Wait for all validators to start');
    const accounts = await Promise.all(pairs.map(async pair => {
      const [sender, recipient] = await Promise.all([peer.account(pair.sender.id), peer.account(pair.recipient.id)]);
      return {
        balance: BigInt(sender.balance), nonce: BigInt(sender.nonce),
        credit: BigInt(recipient.balance), recipientNonce: BigInt(recipient.nonce)
      };
    }));
    return {height:status.height, accounts};
  }));
  for (const view of views) assert.deepEqual(view.accounts, views[0].accounts, 'Account states differ');
  return {heights: views.map(v => v.height), accounts: views[0].accounts};
}

async function payment(peers, pair, lane, cycle, old) {
  const {sender, recipient} = pair;
  const start = performance.now();
  const body = await peers[0].prepare(sender.id, {kind:'transfer',to:recipient.id,value});
  assert.equal(JSON.parse(body)[10], String(old.nonce));
  const wire = signDev(sender, body);
  const id = txId(wire);
  const fee = String(21_000 + 4 * Buffer.byteLength(wire));
  active.add(id);
  const first = await peers[0].submit(wire);
  const primaryMs = roundMs(performance.now() - start);
  assert.equal(first.txId, id);
  assert.equal(first.kind, 'transfer');
  assert.equal(first.status, 'success');
  assert.equal(first.sender, sender.id);
  assert.equal(first.payer, sender.id);
  assert.equal(first.to, recipient.id);
  assert.equal(first.value, value);
  assert.equal(first.fee, fee);
  assert.equal(first.gasUsed, fee);
  const others = await Promise.all(peers.slice(1).map(peer => peer.wait(id)));
  for (const receipt of others) assert.deepEqual(receipt, first, 'Receipt mismatch across validator APIs');
  const allFourMs = roundMs(performance.now() - start);
  active.delete(id);
  return {cycle, lane, txId:id, height:first.height, primaryMs, allFourMs, feeAtlv:fee};
}

async function run() {
  assert.deepEqual(process.argv.slice(2), ['--disposable'], 'Pass --disposable for eight fresh accounts and 64 test transfers');
  assert(typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin), 'Set TALVA_GENESIS to the trusted initializer digest');
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{4})$/.exec(origin);
  assert(match && Number(match[1]) >= 18545 && Number(match[1]) <= 48545,
    'Set TALVA_RPC to the first loopback validator API, including its optional test offset');
  const peers = await Promise.all([0,10,20,30].map(n => Devnet.connect('http://127.0.0.1:' + (Number(match[1]) + n), pin)));
  const pairs = Array.from({length:lanes}, () => ({sender:devKey(), recipient:devKey()}));
  const setup = [];
  for (const {sender, recipient} of pairs) {
    for (const key of [sender,recipient]) {
      const receipt = await peers[0].sendDev(key, {kind:'register'});
      assert.equal(receipt.status, 'success');
      assert.equal(receipt.kind, 'register');
      assert.equal(receipt.sender, key.id);
      await Promise.all(peers.slice(1).map(async peer => assert.deepEqual(await peer.wait(receipt.txId),receipt)));
      setup.push({txId:receipt.txId, feeAtlv:receipt.fee});
    }
  }
  let before = await snapshot(peers,pairs);
  const availability = [before.heights];
  const began = new Date().toISOString();
  const ids = new Set();
  for (let cycle = 1; cycle <= cycles; cycle++) {
    // Match the same four accounts in each cycle and alternate the treatment order.
    for (const mode of cycle % 2 ? ['sequential','concurrent'] : ['concurrent','sequential']) {
      const transfer = (pair, lane) => payment(peers, pair, lane, cycle, before.accounts[lane]);
      const group = [];
      if (mode === 'sequential') {
        for (const [lane,pair] of pairs.entries()) group.push(await transfer(pair,lane));
      } else {
        const batch = await Promise.allSettled(pairs.map(transfer));
        const failure = batch.find(item => item.status === 'rejected');
        if (failure) throw failure.reason;
        group.push(...batch.map(item => item.value));
      }
      const after = await snapshot(peers,pairs);
      for (const [i, height] of after.heights.entries()) {
        assert(height > before.heights[i], 'Validator height did not advance');
        assert(height >= Math.max(...group.map(r => r.height)));
      }
      for (const r of group) {
        assert(!ids.has(r.txId), 'Duplicate transaction ID');
        ids.add(r.txId);
        const previous = before.accounts[r.lane], current = after.accounts[r.lane];
        assert.equal(previous.balance - current.balance, BigInt(value) + BigInt(r.feeAtlv));
        assert.equal(current.credit - previous.credit, BigInt(value));
        assert.equal(current.nonce, previous.nonce + 1n);
        assert.equal(current.recipientNonce, previous.recipientNonce);
      }
      availability.push(after.heights);
      modes[mode].push(...group);
      before = after;
    }
  }
  assert.equal(ids.size, 2 * count);
  return {
    scope:'Disposable loopback, cohosted validator observations only. No independent finality, uptime or public throughput claim.',
    network:NETWORK, genesis:pin, began, ended:new Date().toISOString(), node:process.version,
    os:platform(), logicalCpus:cpus().length, memoryBytes:totalmem(),
    measurement:'Per transfer, SDK preparation through observed receipt. Nearest-rank percentiles in ms. Secondary reads follow primary confirmation.',
    cycles, valueAtlv:value, setup, validatorHeightCheckpoints:availability,
    sequential:{maxInFlight:1,...summary(modes.sequential)},
    concurrent:{maxInFlight:4,...summary(modes.concurrent)}
  };
}

run().then(report => console.log(JSON.stringify(report,null,2))).catch(e => {
  console.error(JSON.stringify({
    error:e.message, complete:false, measured:{sequential:modes.sequential.length,concurrent:modes.concurrent.length},
    inspectBeforeRetry:[...active]
  }));
  process.exitCode = 1;
});
