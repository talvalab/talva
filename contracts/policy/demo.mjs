// Explicit opt-in test: signing keys are disposable, process-memory only.
import assert from 'node:assert/strict';
import {Interface, concat} from 'ethers';
import {Devnet, devKey, handle, parseTLV} from '../../packages/sdk/index.ts';
import {compileSpendPass} from './compile.mjs';

const pin = process.env.TALVA_GENESIS;
assert.match(pin ?? '', /^[0-9a-f]{64}$/, 'Set TALVA_GENESIS to your trusted disposable devnet genesis hash');
const primary = await Devnet.connect('http://127.0.0.1:18545', pin);
const peers = await Promise.all([18555, 18565, 18575].map(p => Devnet.connect('http://127.0.0.1:' + p, pin)));
const validators = [primary, ...peers];
const [owner, delegate, recipient] = [devKey(), devKey(), devKey()];
const balance = async (node, id) => BigInt((await node.account(id)).balance);
for (const key of [owner, delegate, recipient]) {
  assert.equal((await primary.sendDev(key, {kind: 'register'})).status, 'success');
}
const initialRecipient = await balance(primary, recipient.id);
const initialOwner = await balance(primary, owner.id);
const principal = parseTLV('1'), cap = parseTLV('0.3'), paid = parseTLV('0.2');
const artifact = compileSpendPass(), abi = new Interface(artifact.abi);
const expiry = Math.floor(Date.now() / 1000) + 120;
const data = concat(['0x' + artifact.bytecode, abi.encodeDeploy([
  handle(delegate.id), handle(recipient.id), cap, expiry,
])]).slice(2);
const deploy = await primary.sendDev(owner, {kind: 'evm-create', value: principal, data});
assert.equal(deploy.status, 'success');
const {contractAddress: to} = deploy;
assert.match(to, /^0x[0-9a-f]{40}$/);
const call = (k, m, args = []) => primary.sendDev(k, {kind: 'evm-call', to,
  data: abi.encodeFunctionData(m, args).slice(2)});
const paidReceipt = await call(delegate, 'spend', [1n, paid]);
assert.equal(paidReceipt.status, 'success');
assert.equal((await call(delegate, 'spend', [1n, paid])).status, 'reverted');
assert.equal((await call(delegate, 'spend', [2n, BigInt(cap) + 1n])).status, 'reverted');
const revoke = await call(owner, 'revoke');
assert.equal(revoke.status, 'success');
assert.equal((await call(delegate, 'spend', [2n, 1n])).status, 'reverted');
for (const node of validators) {
  const observed = await node.wait(revoke.txId);
  assert.deepEqual([observed.txId, observed.height, observed.status], [revoke.txId, revoke.height, 'success']);
  assert.equal(await balance(node, recipient.id), initialRecipient + BigInt(paid));
  assert.equal(await balance(node, owner.id), initialOwner - BigInt(paid) - BigInt(deploy.fee) - BigInt(revoke.fee));
  assert.equal((await node.get('/v1/contracts/' + to)).balance, '0');
}
console.log(JSON.stringify({
  network: 'talva-devnet-1', scope: 'disposable single-host devnet, matching node observations',
  contractAddress: to, initCodeHash: artifact.initCodeHash,
  spendTx: paidReceipt.txId, closeTx: revoke.txId, paidAtlv: paid, agreeingApis: validators.length,
}));
