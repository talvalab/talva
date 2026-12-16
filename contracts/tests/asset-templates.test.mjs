import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createVM } from '@ethereumjs/vm';
import { Mainnet, createCustomCommon, Hardfork } from '@ethereumjs/common';
import { createAddressFromString } from '@ethereumjs/util';
import { Interface, getBytes, hexlify, id, zeroPadValue, ZeroAddress } from 'ethers';
import { compileFixedSupply, compileGovernedTestUSD, fixedSupplyInitCode } from '../asset-templates/compile.mjs';
import { compile as compileIssuer } from '../compile.mjs';

const fixed = compileFixedSupply();
const abi = new Interface(fixed.abi);
const addr = n => '0x' + n.toString(16).padStart(40,'0');
const [deployer, treasury, holder, spender, unregistered, deployedContract] = [16,17,18,19,20,21].map(addr);
const set = new Set([deployer,treasury,holder,spender]);
const supply = 20_000_000n;
const request = {name:'Talva Fixture',symbol:'TFX1',decimals:6,supplyBaseUnits:String(supply),recipient:treasury};
const init = fixedSupplyInitCode(fixed,request);
const address = createAddressFromString;
const gasLimit = 8_000_000n;

function machine({chainId=771811, registry=true, malformed=false}={}) {
  const common = createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const precompile = {address:addr(0x101),function:({data})=>{
    const hex = hexlify(data);
    const registered = hex.length===74 && hex.startsWith(id('isPQAccount(address)').slice(0,10)+'0'.repeat(24))
      && set.has('0x'+hex.slice(-40));
    return { executionGasUsed:20_000n,
      returnValue:getBytes(zeroPadValue(registered ? (malformed ? '0x02':'0x01') : '0x00',32)) };
  }};
  return createVM({common,evmOpts:{customPrecompiles:registry ? [precompile] : []}});
}

async function deploy(vm, data=init, from=deployer) {
  return vm.evm.runCall({caller:address(from), data:getBytes(data), gasLimit});
}

async function fixture() {
  const vm = await machine();
  const result = await deploy(vm);
  assert.ifError(result.execResult.exceptionError);
  async function call(from, method, args=[], expect=true) {
    const {execResult} = await vm.evm.runCall({caller:address(from), to:result.createdAddress,
      data:getBytes(abi.encodeFunctionData(method,args)), gasLimit});
    assert.equal(!execResult.exceptionError,expect,method);
    return execResult;
  }
  async function read(method,...args) {
    return abi.decodeFunctionResult(method,(await call(deployer,method,args)).returnValue)[0];
  }
  return {vm,result,call,read};
}

test('fixed-supply constructor and unsigned planner enforce exact devnet profiles',async()=>{
  assert.equal(fixed.devnetOnly,true);
  assert.equal(fixed.initCodeHash,createHash('sha256').update(Buffer.from(fixed.bytecode,'hex')).digest('hex'));
  for (const invalid of [{name:' X'},{name:'A\n'},{symbol:'tlv'},{symbol:'TLV\n'},{symbol:'9R'},
      {decimals:19},{supplyBaseUnits:'01'},{supplyBaseUnits:'1\n'},{supplyBaseUnits:100},{supplyBaseUnits:'0'},
      {supplyBaseUnits:String(1n<<128n)},{recipient:ZeroAddress},{extra:true}]) {
    assert.throws(()=>fixedSupplyInitCode(fixed,{...request,...invalid}),Error);
  }
  for (const options of [{chainId:1},{registry:false},{malformed:true}]) {
    assert.ok((await deploy(await machine(options))).execResult.exceptionError);
  }
  assert.ok((await deploy(await machine(),init,unregistered)).execResult.exceptionError);
  assert.ok((await deploy(await machine(),fixedSupplyInitCode(fixed,{...request,recipient:unregistered})))
    .execResult.exceptionError);
  const invalidSupply = '0x'+fixed.bytecode+abi.encodeDeploy(['Name','NS',6,0,treasury]).slice(2);
  assert.ok((await deploy(await machine(),invalidSupply)).execResult.exceptionError);
});

test('full supply goes to the reviewed recipient; no issuer privileges or mutable supply',async()=>{
  const {result,read} = await fixture();
  assert.equal(await read('name'),'Talva Fixture');
  assert.equal(await read('symbol'),'TFX1');
  assert.equal(await read('decimals'),6n);
  assert.equal(await read('totalSupply'),supply);
  assert.equal(await read('balanceOf',treasury),supply);
  assert.equal(await read('balanceOf',deployer),0n);
  const [,topics,data] = result.execResult.logs[0];
  const minted = abi.parseLog({topics:topics.map(hexlify),data:hexlify(data)});
  assert.deepEqual(minted.args.toArray(),[ZeroAddress,treasury,supply]);
  for (const method of ['mint','burn','pause','freeze','owner','upgradeTo','bridgeMint']) {
    assert.equal(abi.hasFunction(method),false);
  }
});

test('ERC-20 transfers and approvals preserve supply and reject unsupported recipients',async()=>{
  const {vm,call,read} = await fixture();
  await call(treasury,'transfer',[holder,1000n]);
  await call(treasury,'transfer',[treasury,12n]); // self-transfer is balance-neutral
  const zero = await call(holder,'transfer',[treasury,0n]);
  assert.equal(zero.logs.length,1);
  await call(holder,'transfer',[unregistered,1n],false);
  await call(holder,'transfer',[ZeroAddress,1n],false);
  await call(holder,'transfer',[treasury,1001n],false);

  await vm.stateManager.putCode(address(deployedContract),new Uint8Array([0x00]));
  await call(holder,'transfer',[deployedContract,10n]);
  assert.equal(await read('balanceOf',deployedContract),10n);
  await call(holder,'approve',[spender,60n]);
  await call(spender,'transferFrom',[holder,unregistered,10n],false);
  assert.equal(await read('allowance',holder,spender),60n);
  await call(spender,'transferFrom',[holder,treasury,61n],false);
  await call(spender,'transferFrom',[holder,treasury,40n]);
  assert.equal(await read('allowance',holder,spender),20n);
  await call(holder,'approve',[spender,0n]);
  await call(spender,'transferFrom',[holder,treasury,1n],false);
  assert.equal(await read('allowance',holder,spender),0n);
  let total=0n;
  for (const account of [deployer,treasury,holder,spender,deployedContract,unregistered]) {
    total+=await read('balanceOf',account);
  }
  assert.equal(total,supply);
});

test('governed stablecoin template is byte-for-byte the supported TTUSD artifact',()=>{
  const governed=compileGovernedTestUSD();
  const existing=compileIssuer();
  assert.equal(governed.chainId,771811);
  assert.equal(governed.devnetOnly,true);
  assert.equal(governed.bytecode,existing.bytecode);
  assert.ok(governed.metadata.includes('test-only|no-backing'));
});

test('offline review binds full identities, trusted genesis, nonce and init code; predicts actual CREATE',async()=>{
  const {planDeployment} = await import('../asset-templates/plan.mjs');
  const genesis = 'ab'.repeat(32);
  const {recipient,...metadata} = request;
  const input = {network:'talva-devnet-1',chainId:771811,genesis,deployerId:'11'.repeat(12)+deployer.slice(2),
    deployerNonce:'3',recipientId:'22'.repeat(12)+recipient.slice(2),metadata};
  const plan = planDeployment(input,genesis);
  assert.equal(plan.unsigned.data,init.slice(2));
  assert.equal(plan.unsigned.sender,input.deployerId);
  assert.equal(plan.unsigned.nonce,'3');
  assert.equal(plan.unsigned.to,'');
  assert.equal(plan.unsigned.value,'0');
  assert.equal(plan.initCodeSha256,createHash('sha256').update(Buffer.from(plan.unsigned.data,'hex')).digest('hex'));
  assert.equal(plan.approvalFingerprint,planDeployment({...input,metadata:Object.fromEntries(
    Object.entries(metadata).reverse())},genesis).approvalFingerprint);
  assert.notEqual(plan.approvalFingerprint,planDeployment({...input,
    recipientId:'aa'.repeat(12)+recipient.slice(2)},genesis).approvalFingerprint);
  assert.notEqual(plan.approvalFingerprint,planDeployment({...input,
    deployerNonce:'4'},genesis).approvalFingerprint);
  assert.notEqual(plan.approvalFingerprint,planDeployment({...input,
    metadata:{...metadata,name:'Updated name'}},genesis).approvalFingerprint);
  assert.notEqual(plan.approvalFingerprint,planDeployment({...input,genesis:'cd'.repeat(32)},
    'cd'.repeat(32)).approvalFingerprint);
  assert.throws(()=>planDeployment(input,'ab'.repeat(31)+'ac'),/unpinned/);
  for (const invalid of [{network:'talva-mainnet-1'},{deployerNonce:'03'},{deployerNonce:'18446744073709551615'},
    {recipientId:'ff'.repeat(12)+deployer.slice(2)},{recipientId:recipient},{chainId:'771811'},{privateKey:'no'}]) {
    assert.throws(()=>planDeployment({...input,...invalid},genesis));
  }
  const {createAccount} = await import('@ethereumjs/util');
  const vm = await machine();
  await vm.stateManager.putAccount(address(deployer),createAccount({nonce:3n,balance:0n}));
  const deployed = await deploy(vm,'0x'+plan.unsigned.data);
  assert.ifError(deployed.execResult.exceptionError);
  assert.equal(deployed.createdAddress.toString(),plan.token);
});
