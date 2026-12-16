import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Mainnet, createCustomCommon, Hardfork} from '@ethereumjs/common';
import {createVM} from '@ethereumjs/vm';
import {createBlock} from '@ethereumjs/block';
import {createAccount, createAddressFromString} from '@ethereumjs/util';
import {Interface, id, getBytes, concat} from 'ethers';
import {compileSpendPass} from '../policy/compile.mjs';

const artifact = compileSpendPass(), abi = new Interface(artifact.abi);
const [owner, delegate, recipient, stranger] = ['1', '2', '3', '4'].map(c => '0x' + c.repeat(40));
const address = createAddressFromString;
const UTC_NEXT_DAY = 86_400;
const EXPIRY = 172_800;
const PQ_SELECTOR = id('isPQAccount(address)').slice(2, 10);

async function setup(chainId = 771811) {
  const common = createCustomCommon({chainId}, Mainnet, {hardfork: Hardfork.Shanghai});
  const registered = new Set([owner, delegate, recipient]);
  const registry = {address: '0x' + '101'.padStart(40, '0'), function: ({data}) => {
    const h = Buffer.from(data).toString('hex');
    const valid = h.length === 72 && h.slice(0, 32) === PQ_SELECTOR + '0'.repeat(24) &&
      registered.has('0x' + h.slice(32));
    return {executionGasUsed: 3000n, returnValue: Buffer.concat([Buffer.alloc(31), Buffer.of(+valid)])};
  }};
  const vm = await createVM({common, evmOpts: {customPrecompiles: [registry]}});
  await vm.stateManager.putAccount(address(owner), createAccount({balance: 10_000n}));
  await vm.stateManager.putAccount(address(delegate), createAccount({balance: 42n}));
  const block = t => createBlock({header: {number: 100n, timestamp: BigInt(t)}}, {common});
  const balance = async a => (await vm.stateManager.getAccount(typeof a === 'string' ? address(a) : a))?.balance ?? 0n;
  let to;
  async function deploy({spender = delegate, payee = recipient, max = 100n, expiry = EXPIRY, value = 350n} = {}) {
    const data = getBytes(concat(['0x' + artifact.bytecode, abi.encodeDeploy([spender, payee, max, expiry])]));
    const result = await vm.evm.runCall({caller: address(owner), block: block(100), value, gasLimit: 3_000_000n, data});
    if (!result.execResult.exceptionError) to = result.createdAddress;
    return !result.execResult.exceptionError;
  }
  async function call(who, method, args, t, ok, revert) {
    const result = await vm.evm.runCall({caller: address(who), to, block: block(t), gasLimit: 1_000_000n,
      data: getBytes(abi.encodeFunctionData(method, args))});
    assert.equal(!result.execResult.exceptionError, ok, method + ' at ' + t);
    if (revert) assert.equal(abi.parseError(result.execResult.returnValue)?.name, revert);
    return result.execResult.returnValue;
  }
  const spend = (who, seq, n, t, ok, revert) => call(who, 'spend', [seq, n], t, ok, revert);
  const revoke = (who, t, ok, revert) => call(who, 'revoke', [], t, ok, revert);
  const read = async (name, t = 100) => abi.decodeFunctionResult(name, await call(owner, name, [], t, true))[0];
  return {deploy, spend, revoke, balance, read, registered, escrow: () => balance(to)};
}

test('Spend Pass accepts only the development chain, funded terms and distinct registered roles', async () => {
  assert.equal(await (await setup(1)).deploy(), false);
  const {deploy, balance, registered} = await setup();
  for (const terms of [
    {spender: owner}, {payee: owner}, {payee: delegate}, {payee: stranger},
    {value: 0n}, {max: 0n}, {max: 351n}, {expiry: 100}, {expiry: 100 + 365 * 86_400 + 1},
  ]) assert.equal(await deploy(terms), false);
  registered.delete(owner);
  assert.equal(await deploy(), false);
  assert.equal(await balance(owner), 10_000n);
});

test('fixed paid recipient, exact sequence, registered delegate and enforced UTC boundary', async () => {
  const {deploy, spend, read, escrow, balance, registered} = await setup();
  assert.equal(await deploy(), true);
  await spend(stranger, 1n, 60n, 110, false, 'Unauthorized');
  await spend(delegate, 2n, 60n, 110, false, 'WrongSequence');
  await spend(delegate, 1n, 0n, 110, false, 'LimitExceeded');
  registered.delete(recipient);
  await spend(delegate, 1n, 60n, 110, false, 'NotRegistered');
  registered.add(recipient);
  registered.delete(delegate);
  await spend(delegate, 1n, 60n, 110, false, 'NotRegistered');
  registered.add(delegate);
  await spend(delegate, 1n, 60n, 110, true);
  await spend(delegate, 1n, 60n, 110, false, 'WrongSequence');
  await spend(delegate, 2n, 41n, UTC_NEXT_DAY - 1, false, 'LimitExceeded');
  await spend(delegate, 2n, 40n, UTC_NEXT_DAY - 1, true);
  await spend(delegate, 3n, 1n, UTC_NEXT_DAY - 1, false, 'LimitExceeded');
  await spend(delegate, 3n, 100n, UTC_NEXT_DAY, true);
  assert.equal(await read('remaining', UTC_NEXT_DAY), 150n);
  assert.equal(await read('nextSequence', UTC_NEXT_DAY), 4n);
  assert.equal(await escrow(), 150n);
  assert.equal(await balance(recipient), 200n);
  assert.equal(await balance(delegate), 42n);
  assert.equal(await balance(stranger), 0n);
});

test('expiry is inclusive for denial, revoke refunds remainder and cannot redirect or replay', async () => {
  const {deploy, spend, revoke, read, escrow, balance} = await setup();
  assert.equal(await deploy(), true);
  await spend(delegate, 1n, 100n, EXPIRY - 1, true);
  await spend(delegate, 2n, 1n, EXPIRY, false, 'Inactive');
  assert.equal(await escrow(), 250n);
  await revoke(delegate, EXPIRY, false, 'Unauthorized');
  await revoke(owner, EXPIRY, true);
  await revoke(owner, EXPIRY, false, 'Inactive');
  assert.equal(await read('closed', EXPIRY), true);
  assert.equal(await escrow(), 0n);
  assert.equal(await balance(owner), 9_900n);
  assert.equal(await balance(recipient), 100n);
});

test('either on-chain ordering is deterministic when a spend and revocation compete', async () => {
  for (const spendFirst of [false, true]) {
    const {deploy, spend, revoke, escrow, balance} = await setup();
    assert.equal(await deploy({value: 100n}), true);
    if (spendFirst) await spend(delegate, 1n, 100n, 200, true);
    await revoke(owner, 200, true);
    await spend(delegate, spendFirst ? 2n : 1n, 1n, 200, false, 'Inactive');
    assert.equal(await escrow(), 0n);
    assert.equal(await balance(owner), spendFirst ? 9_900n : 10_000n);
    assert.equal(await balance(recipient), spendFirst ? 100n : 0n);
  }
});

test('escrow has no external-balance pull and total budget cannot be exceeded next day', async () => {
  const {deploy, spend, revoke, balance, escrow} = await setup();
  assert.equal(await deploy({value: 150n}), true);
  await spend(delegate, 1n, 100n, 110, true);
  await spend(delegate, 2n, 51n, UTC_NEXT_DAY, false, 'LimitExceeded');
  await spend(delegate, 2n, 50n, UTC_NEXT_DAY, true);
  await spend(delegate, 3n, 1n, UTC_NEXT_DAY, false, 'LimitExceeded');
  await revoke(owner, UTC_NEXT_DAY, true);
  assert.equal(await escrow(), 0n);
  assert.equal(await balance(owner), 9_850n);
  assert.equal(await balance(recipient), 150n);
});
