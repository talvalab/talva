// A single-use native TLV staking rehearsal for a quiet four-process disposable network.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Devnet, NETWORK, devKey, formatTLV, parseTLV, signDev, txId } from '../packages/sdk/index.ts';

const pin = process.env.TALVA_GENESIS;
const origin = process.env.TALVA_RPC ?? 'http://127.0.0.1:18545';
const principal = parseTLV('1.25');
const lockSeconds = 21 * 24 * 60 * 60;
const receipts = [];
let outstanding;

async function checkBlockTime(port, height, tx) {
  const response = await fetch('http://127.0.0.1:' + port + '/block?height=' + height, {
    redirect:'error', signal:AbortSignal.timeout(5000)
  });
  assert(response.ok, 'Cannot read local CometBFT block');
  const block = (await response.json()).result?.block;
  assert.equal(block?.header?.chain_id, NETWORK);
  assert.equal(block.header.height, String(height));
  assert(block.data.txs.some(raw => txId(Buffer.from(raw, 'base64').toString('utf8')) === tx),
    'Unbond receipt not found in its block');
  const seconds = Math.floor(Date.parse(block.header.time) / 1000);
  assert(Number.isSafeInteger(seconds) && seconds > 0);
  return seconds;
}

async function run() {
  assert(process.argv.length === 3 && process.argv[2] === '--disposable',
    'Use --disposable only with fresh cohosted devnet validators');
  assert(typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin), 'Pin TALVA_GENESIS from the local initializer');
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{4})$/.exec(origin);
  assert(match && Number(match[1]) >= 18545 && Number(match[1]) <= 48545, 'Expected the first local application API');
  const base = Number(match[1]), offsets = [0,10,20,30];
  const peers = await Promise.all(offsets.map(n => Devnet.connect('http://127.0.0.1:' + (base+n), pin)));
  const primary = peers[0], key = devKey();
  async function same(read) {
    const [first, ...rest] = await Promise.all(peers.map(read));
    for (const other of rest) assert.deepEqual(other, first, 'Mismatch across application APIs');
    return first;
  }
  const account = () => same(peer => peer.account(key.id));
  const validators = () => same(peer => peer.get('/v1/validators'));
  const counters = () => same(async peer => (await peer.status()).fees);
  const beforeFees = await counters();
  const original = await validators();
  assert.equal(original.length, 4);
  const chosen = original[0];
  const to = chosen.id;

  async function send(op, nonce) {
    const body = await primary.prepare(key.id, op);
    assert.equal(JSON.parse(body)[10], String(nonce));
    const wire = signDev(key,body);
    outstanding = txId(wire);
    const r = await primary.submit(wire);
    assert.equal(r.txId, outstanding);
    assert.equal(r.kind, op.kind);
    assert.equal(r.status, 'success');
    assert.equal(r.sender, key.id);
    assert.equal(r.payer, key.id);
    assert.equal(r.to, op.to ?? '');
    assert.equal(r.value, op.value ?? '0');
    assert.equal(r.fee, String(21000 + 4 * Buffer.byteLength(wire)));
    assert.equal(r.gasUsed, r.fee);
    await Promise.all(peers.slice(1).map(async peer => assert.deepEqual(await peer.wait(r.txId), r)));
    receipts.push({kind:r.kind, height:r.height, txId:r.txId, feeAtlv:r.fee});
    outstanding = undefined;
    return r;
  }

  const registration = await send({kind:'register'},0);
  const funded = await account();
  assert.equal(BigInt(funded.balance) + BigInt(registration.fee), BigInt(parseTLV('100')));
  assert.equal(funded.rewards,'0');
  assert.equal(funded.pending,'0');

  const deposit = await send({kind:'delegate',to,value:principal},1);
  const staked = (await validators()).find(v => v.id === to);
  assert.equal(BigInt(staked.bond), BigInt(chosen.bond) + BigInt(principal));
  assert.equal(staked.power, Number(BigInt(staked.bond) / 10n**18n));
  const active = await primary.account(key.id);
  assert.equal(active.delegations[to],principal);
  assert.equal(active.nonce,'2');
  assert.equal(BigInt(active.balance),BigInt(funded.balance) - BigInt(principal) - BigInt(deposit.fee));

  // Rewards accrue on previous-block delegations. Observe actual accrual
  // before unbonding, then compare the frozen reward on every local node.
  const deadline = Date.now() + 30000;
  let earnedBeforeUnbond;
  do {
    assert(Date.now() < deadline, 'No eligible delegated reward was observed in time');
    await sleep(200);
    if ((await primary.status()).height < deposit.height + 3) continue;
    earnedBeforeUnbond = (await primary.account(key.id)).rewards;
  } while (!earnedBeforeUnbond || BigInt(earnedBeforeUnbond) === 0n);

  const unbond = await send({kind:'undelegate',to,value:principal},2);
  assert.deepEqual(await validators(),original,'Validator bond or power did not return to baseline');
  const pending = await account();
  assert.equal(pending.delegations[to],'0');
  assert.equal(pending.pending,principal);
  assert.equal(pending.nonce,'3');
  assert.equal(BigInt(pending.balance), BigInt(active.balance) - BigInt(unbond.fee));
  assert(BigInt(pending.rewards) >= BigInt(earnedBeforeUnbond));
  const blockTimes = await Promise.all(offsets.map(n =>
    checkBlockTime(26657 + base - 18545 + n, unbond.height, unbond.txId)));
  for (const seconds of blockTimes) assert.equal(pending.release,seconds + lockSeconds);

  const denied = signDev(key, await primary.prepare(key.id, {kind:'withdraw'}));
  const deniedId = txId(denied);
  await assert.rejects(primary.submit(denied), e => e.status === 400, 'Expected early withdrawal refusal');
  assert.deepEqual(await account(),pending,'Early withdrawal changed state');
  const claim = await send({kind:'claim'},3);
  const end = await account();
  assert.equal(end.nonce,'4');
  assert.equal(end.rewards,'0');
  assert.equal(end.pending,principal);
  assert.equal(end.release,pending.release);
  assert.equal(end.delegations[to],'0');
  assert.equal(BigInt(end.balance) + BigInt(claim.fee) - BigInt(pending.balance), BigInt(pending.rewards));
  for (const peer of peers) {
    await assert.rejects(peer.get('/v1/receipts/' + deniedId), e => e.status === 404);
  }

  // Test on a private, idle chain so the accounting delta contains only
  // these four transactions. The fee reward pool is shared by all eligible stake.
  const totalFees = receipts.reduce((sum,r) => sum + BigInt(r.feeAtlv),0n);
  const tenths = receipts.reduce((sum,r) => sum + BigInt(r.feeAtlv) / 10n,0n);
  const expectedFees = {company:tenths, ecosystem:tenths, burn:tenths, rewards:totalFees-3n*tenths};
  const afterFees = await counters();
  for (const [pool,amount] of Object.entries(expectedFees)) {
    assert.equal(BigInt(afterFees[pool]) - BigInt(beforeFees[pool]), amount,
      'Unexpected fee delta. Use a quiet disposable network.');
  }
  assert.equal(BigInt(end.balance) + BigInt(end.pending) + totalFees, BigInt(parseTLV('100')) + BigInt(pending.rewards));

  return {
    network:NETWORK, genesis:pin, validator:to, matchingValidators:peers.length, account:key.id,
    stakeAtlv:principal, powerBefore:chosen.power, powerDuring:staked.power, powerRestored:chosen.power,
    beforeUnbondRewardsAtlv:earnedBeforeUnbond, claimedAtlv:pending.rewards, claimedTLV:formatTLV(pending.rewards),
    claimFeeAtlv:claim.fee, finalClaimableAtlv:end.rewards, finalAvailableAtlv:end.balance,
    pendingAtlv:end.pending, unbondTime:blockTimes[0], releaseTime:end.release, unbondSeconds:lockSeconds,
    earlyWithdrawalHTTP:400, earlyWithdrawalId:deniedId, matureWithdrawalTestedOnLiveChain:false,
    totalFeesAtlv:String(totalFees), feeSplitAtlv:Object.fromEntries(Object.entries(expectedFees).map(([k,v])=>[k,String(v)])),
    receipts,
    scope:'Four cohosted local nodes. One disposable test grant. Rewards vary by block time and participation. No production yield or independent finality proof.'
  };
}

run().then(report => console.log(JSON.stringify(report,null,2))).catch(e => {
  console.error(JSON.stringify({error:e.message,complete:false,receipts,inspectBeforeRetry:outstanding}));
  process.exitCode = 1;
});
