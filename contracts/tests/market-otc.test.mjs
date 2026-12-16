import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import solc from 'solc';
import {Mainnet, createCustomCommon, Hardfork} from '@ethereumjs/common';
import {createVM} from '@ethereumjs/vm';
import {createBlock} from '@ethereumjs/block';
import {createAccount, createAddressFromString as addr} from '@ethereumjs/util';
import {Interface, id, concat, getBytes} from 'ethers';

const source = 'market/DevnetOTC.sol';
const sources = Object.fromEntries([source, 'consumer/DevnetAccounts.sol'].map(name =>
  [name, {content: readFileSync(new URL('../'+name, import.meta.url), 'utf8')}]));
const compiled = JSON.parse(solc.compile(JSON.stringify({
  language: 'Solidity', sources,
  settings: {evmVersion:'shanghai', optimizer:{enabled:true, runs:200},
    outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}
})));
assert.deepEqual(compiled.errors ?? [], []);
const {DevnetOTC, DemoLot} = compiled.contracts[source];
const otc = new Interface(DevnetOTC.abi), token = new Interface(DemoLot.abi);
const [maker, taker, other] = ['1','2','3'].map(v=>'0x'+v.repeat(40));
const sell = 1250000n, buy = 750000n, supply = 1000000000000n;
const terms = [taker,sell,buy,10];
const selector = id('isPQAccount(address)').slice(2,10);

async function fixture(chainId=771811, withRegistry=true) {
  const common = createCustomCommon({chainId}, Mainnet, {hardfork:Hardfork.Shanghai});
  const registered = new Set([maker,taker,other]);
  const registry = {address:'0x'+'101'.padStart(40,'0'), function:({data})=>{
    const h = Buffer.from(data).toString('hex');
    const yes = h.length===72 && h.slice(0,32)===selector+'0'.repeat(24) && registered.has('0x'+h.slice(32));
    return {executionGasUsed:3000n, returnValue:Buffer.concat([Buffer.alloc(31),Buffer.of(+yes)])};
  }};
  const vm = await createVM({common, evmOpts:{customPrecompiles:withRegistry?[registry]:[]}});
  for (const a of registered) await vm.stateManager.putAccount(addr(a),createAccount({balance:10000n}));
  async function invoke(caller, to, data, h, ok, label) {
    const block = createBlock({header:{number:BigInt(h),timestamp:10000n}},{common});
    const r = await vm.evm.runCall({caller:addr(caller), to, block, data:getBytes(data), gasLimit:7000000n});
    assert.equal(r.execResult.exceptionError?.error, ok ? undefined : 'revert', label);
    return r;
  }
  async function deploy(args=terms, ok=true) {
    const data = concat(['0x'+DevnetOTC.evm.bytecode.object,otc.encodeDeploy(args)]);
    const {createdAddress:market} = await invoke(maker,undefined,data,100,ok,'deploy');
    if (!ok) return;
    async function call(who, to, method, args=[], success=true, h=103) {
      const abi = to===market ? otc : token;
      const r = await invoke(who,to,abi.encodeFunctionData(method,args),h,success,method);
      if (success) return abi.decodeFunctionResult(method,r.execResult.returnValue).at(0);
      assert.deepEqual(r.execResult.logs ?? [],[]);
    }
    const base = addr(await call(maker,market,'base',[],true,100));
    const quote = addr(await call(maker,market,'quote',[],true,100));
    const exact = [base.toString(),quote.toString(),sell,buy];
    const approve = async () => {
      await call(maker,base,'approve',[market.toString(),sell],true,101);
      await call(taker,quote,'approve',[market.toString(),buy],true,102);
    };
    const snapshot = async (h=103) => {
      const values = [await call(other,market,'state',[],true,h)];
      for (const [asset,owner] of [[base,maker],[quote,taker]]) {
        for (const a of [maker,taker,other,market.toString()])
          values.push(await call(other,asset,'balanceOf',[a],true,h));
        values.push(await call(other,asset,'allowance',[owner,market.toString()],true,h));
      }
      return values;
    };
    return {market,base,quote,call,approve,exact,snapshot};
  }
  return {deploy,registered};
}

test('OTC: devnet registry, different accounts, short expiry and bounded integer lots required',async()=>{
  await (await fixture(1)).deploy(terms,false);
  await (await fixture(771811,false)).deploy(terms,false);
  const {deploy,registered} = await fixture();
  for (const args of [[maker,sell,buy,10],[taker,0,buy,10],[taker,sell,supply+1n,10],
                      [taker,sell,buy,3],[taker,sell,buy,1001]]) await deploy(args,false);
  registered.delete(taker);
  await deploy(terms,false);
});

test('OTC: only named taker and exact terms; no custody, no replay, no residual approval',async()=>{
  const {deploy,registered} = await fixture();
  const {market,base,quote,call,approve,exact,snapshot} = await deploy();
  assert.notEqual(base.toString(),quote.toString());
  await call(maker,base,'approve',[other,sell],false,101);
  await call(maker,base,'approve',[market.toString(),sell+1n],false,101);
  await call(maker,base,'transfer',[market.toString(),sell],false,101);
  await approve();
  await call(maker,base,'approve',[market.toString(),sell],false);
  await call(other,base,'transferFrom',[maker,taker,sell],false);
  for (const who of [maker,other]) await call(who,market,'fill',exact,false);
  await call(taker,market,'fill',[exact[1],exact[0],sell,buy],false);
  await call(taker,market,'fill',[exact[0],exact[1],sell,buy-1n],false);
  registered.delete(maker);
  await call(taker,market,'fill',exact,false);
  registered.add(maker);
  assert.deepEqual(await snapshot(),[0n,supply,0n,0n,0n,sell,0n,supply,0n,0n,buy]);
  await call(taker,market,'fill',exact);
  await call(taker,market,'fill',exact,false);
  await call(maker,market,'cancel',[],false);
  assert.deepEqual(await snapshot(),[1n,supply-sell,sell,0n,0n,0n,buy,supply-buy,0n,0n,0n]);
});

test('OTC: second leg fails after first transfer; logs, order, both balances and allowances roll back',async()=>{
  const {market,quote,call,approve,exact,snapshot} = await (await fixture()).deploy();
  await approve();
  await call(taker,quote,'transfer',[other,supply]);
  const before = await snapshot();
  await call(taker,market,'fill',exact,false);
  assert.deepEqual(await snapshot(),before);
  await call(other,quote,'transfer',[taker,buy]);
  await call(taker,market,'fill',exact);
  assert.deepEqual(await snapshot(),[1n,supply-sell,sell,0n,0n,0n,buy,0n,supply-buy,0n,0n]);
});

test('OTC: cancellation, revoked approval, and exact expiry each prevent settlement',async()=>{
  for (const mode of ['cancel','revoke','expiry']) {
    const {market,base,quote,call,approve,exact,snapshot} = await (await fixture()).deploy();
    await approve();
    await call(taker,market,'cancel',[],false);
    if (mode==='cancel') await call(maker,market,'cancel');
    if (mode==='revoke') await call(taker,quote,'approve',[market.toString(),0]);
    const before = await snapshot();
    await call(taker,market,'fill',exact,false,mode==='expiry'?110:109);
    assert.deepEqual(await snapshot(110),before);
    await call(maker,base,'approve',[market.toString(),0],true,111);
    await call(taker,quote,'approve',[market.toString(),0],true,111);
  }
});
