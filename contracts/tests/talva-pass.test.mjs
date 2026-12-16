import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBlock } from '@ethereumjs/block';
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common';
import { createAddressFromString as addr } from '@ethereumjs/util';
import { createVM } from '@ethereumjs/vm';
import { getBytes, hexlify, id, Interface, ZeroAddress, ZeroHash } from 'ethers';
import { compileTalvaPass, expectedTalvaPassRuntime } from '../talva-pass/compile.mjs';

const artifact = compileTalvaPass(), abi = new Interface(artifact.abi);
const [issuer, owner, guest, buyer, other] = ['1','2','3','4','5'].map(c => '0x'+c.repeat(40));
const registryAddress = '0x'+'101'.padStart(40,'0');
const item = id('talva-fixture/token/1'), app = id('talva-fixture/tournament'), action = id('use');
const altApp = id('talva-fixture/some-other-app'), altAction = id('trade');
const challenge = id('talva-fixture/application-challenge/1');

async function machine({chainId=771811, malformed=false, includeRegistry=true}={}) {
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const registered=new Set([issuer,owner,guest,buyer]);
  const precompile={address:registryAddress,function:({data})=>{
    const d=Buffer.from(data).toString('hex');
    const valid=d.length===72 && d.slice(0,32)===id('isPQAccount(address)').slice(2,10)+'0'.repeat(24) &&
      registered.has('0x'+d.slice(32));
    return {executionGasUsed:20_000n,returnValue:valid && malformed ? Buffer.of(1) :
      Buffer.concat([Buffer.alloc(31),Buffer.of(Number(valid))])};
  }};
  const vm=await createVM({common,evmOpts:{customPrecompiles:includeRegistry?[precompile]:[]}});
  const block=height=>createBlock({header:{number:BigInt(height),timestamp:BigInt(height*2)}},{common});
  async function deploy(who=issuer){
    return vm.evm.runCall({caller:addr(who),block:block(5),data:getBytes('0x'+artifact.bytecode),gasLimit:8_000_000n});
  }
  return {vm,registered,block,deploy};
}
function events(result) {
  return result.logs.map(([,topics,data])=>abi.parseLog({topics:topics.map(hexlify),data:hexlify(data)}));
}
async function setup(){
  const base=await machine();
  const {createdAddress,execResult}=await base.deploy();
  assert.ifError(execResult.exceptionError);
  async function call(who,method,args=[],height=10,revert) {
    const {execResult:ret}=await base.vm.evm.runCall({caller:addr(who),to:createdAddress,block:base.block(height),
      gasLimit:1_500_000n,data:getBytes(abi.encodeFunctionData(method,args))});
    if (revert) {
      assert.ok(ret.exceptionError,method);
      assert.equal(abi.parseError(ret.returnValue)?.name,revert,method);
      assert.equal(ret.logs.length,0);
    } else assert.ifError(ret.exceptionError);
    return ret;
  }
  const read=async(method,args=[],height=10)=>abi.decodeFunctionResult(method,
    (await call(issuer,method,args,height)).returnValue);
  const mint=(who=issuer,recipient=owner,digest=item,revert)=>call(who,'mint',[recipient,digest],10,revert);
  const canUse=async(height=10,who=guest,scope=app,verb=action,tokenId=1n)=>
    (await read('canUse',[tokenId,who,scope,verb],height))[0];
  return {...base,call,read,mint,canUse,createdAddress};
}

test('immutable devnet issuer and well-formed registry response required',async()=>{
  for(const options of [{chainId:1},{includeRegistry:false},{malformed:true}]){
    assert.ok((await (await machine(options)).deploy()).execResult.exceptionError);
  }
  assert.ok((await (await machine()).deploy(other)).execResult.exceptionError);
  const f=await setup();
  assert.equal((await f.read('issuer'))[0],issuer);
  assert.equal(hexlify(await f.vm.stateManager.getCode(f.createdAddress)),expectedTalvaPassRuntime(issuer));
  assert.notEqual(expectedTalvaPassRuntime(guest),expectedTalvaPassRuntime(issuer));
  assert.throws(()=>expectedTalvaPassRuntime(ZeroAddress));
  assert.equal((await f.read('MAX_ITEMS'))[0],256n);
  assert.equal((await f.read('MAX_GRANT_BLOCKS'))[0],86_400n);
  for(const method of ['approve','transferFrom','setApprovalForAll','supportsInterface','upgradeTo','setIssuer']){
    assert.equal(abi.hasFunction(method),false);
  }
});

test('issuer-only mint, digest uniqueness and registered recipient; cap does not drift',async()=>{
  const f=await setup();
  await f.mint(guest,owner,item,'Unauthorized');
  await f.mint(issuer,other,item,'NotRegistered');
  await f.mint(issuer,owner,ZeroHash,'InvalidItem');
  const first=events(await f.mint());
  assert.equal(first[0].name,'Transfer');
  assert.deepEqual(first[0].args.toArray(),[ZeroAddress,owner,1n]);
  assert.equal(first[1].name,'ItemMinted');
  assert.deepEqual(first[1].args.toArray(),[1n,item]);
  await f.mint(issuer,buyer,item,'InvalidItem');
  assert.equal((await f.read('ownerOf',[1n]))[0],owner);
  assert.equal((await f.read('itemDigestOf',[1n]))[0],item);
  for(let i=2;i<=256;i++) await f.mint(issuer,owner,id('fixture/'+i));
  await f.mint(issuer,owner,id('fixture/257'),'InvalidItem');
  assert.equal((await f.read('balanceOf',[owner]))[0],256n);
  assert.equal((await f.read('totalSupply'))[0],256n);
  await f.call(guest,'ownerOf',[257n],10,'UnknownItem');
});

test('only registered owner can grant registered distinct guest exact bounded scope',async()=>{
  const f=await setup();
  await f.mint();
  for(const who of [issuer,guest,buyer]){
    await f.call(who,'grantUse',[1n,guest,app,action,13n],10,'Unauthorized');
  }
  for(const args of [[1n,owner,app,action,13n],[1n,guest,ZeroHash,action,13n],
    [1n,guest,app,ZeroHash,13n],[1n,guest,app,action,10n],[1n,guest,app,action,86_411n]]) {
    await f.call(owner,'grantUse',args,10,'InvalidGrant');
  }
  await f.call(owner,'grantUse',[1n,ZeroAddress,app,action,13n],10,'NotRegistered');
  const [log]=events(await f.call(owner,'grantUse',[1n,guest,app,action,13n],10));
  assert.equal(log.name,'UseGranted');
  assert.deepEqual(log.args.toArray(),[1n,guest,app,action,13n]);
  assert.deepEqual((await f.read('useGrant',[1n],14)).toArray(),[guest,app,action,13n]);
  assert.equal(await f.canUse(13),true);
  assert.equal(await f.canUse(14),false);
  assert.equal(await f.canUse(12,owner),false);
  assert.equal(await f.canUse(12,guest,altApp),false);
  assert.equal(await f.canUse(12,guest,app,altAction),false);
  assert.equal(await f.canUse(12,guest,app,action,2n),false);
  f.registered.delete(guest);
  assert.equal(await f.canUse(12),false);
  f.registered.add(guest);
  f.registered.delete(owner);
  assert.equal(await f.canUse(12),false);
});

test('actual exercise authenticates the guest and echoes exact application challenge only within validity',async()=>{
  const f=await setup();
  await f.mint();
  await f.call(owner,'grantUse',[1n,guest,app,action,13n],10);
  await f.call(guest,'exerciseUse',[1n,app,action,ZeroHash],11,'InvalidChallenge');
  await f.call(buyer,'exerciseUse',[1n,app,action,challenge],11,'InactiveGrant');
  await f.call(guest,'exerciseUse',[1n,altApp,action,challenge],11,'InactiveGrant');
  await f.call(guest,'exerciseUse',[1n,app,altAction,challenge],11,'InactiveGrant');
  const [log]=events(await f.call(guest,'exerciseUse',[1n,app,action,challenge],13));
  assert.equal(log.name,'UseExercised');
  assert.deepEqual(log.args.toArray(),[1n,guest,app,action,challenge]);
  await f.call(guest,'exerciseUse',[1n,app,action,challenge],14,'InactiveGrant');
  assert.equal((await f.read('ownerOf',[1n]))[0],owner);
  assert.equal((await f.read('balanceOf',[guest]))[0],0n);
});

test('owner revocation, replacement and ownership transfer never leave old guest rights',async()=>{
  const f=await setup();
  await f.mint();
  await f.call(owner,'grantUse',[1n,guest,app,action,30n]);
  for(const [method,args] of [['transfer',[buyer,1n]],['grantUse',[1n,buyer,app,action,50n]],['revokeUse',[1n]]]){
    await f.call(guest,method,args,11,'Unauthorized');
  }
  await f.call(owner,'transfer',[other,1n],11,'NotRegistered');
  assert.equal(await f.canUse(11),true);
  const change=events(await f.call(owner,'grantUse',[1n,buyer,altApp,action,30n],12));
  assert.deepEqual(change.map(e=>e.name),['UseRevoked','UseGranted']);
  assert.equal(await f.canUse(13),false);
  assert.equal(await f.canUse(13,buyer,altApp),true);
  const cancel=events(await f.call(owner,'revokeUse',[1n],13));
  assert.deepEqual(cancel[0].args.toArray(),[1n,buyer]);
  assert.equal(await f.canUse(14,buyer,altApp),false);
  await f.call(owner,'grantUse',[1n,guest,app,action,30n],14);
  const switched=events(await f.call(owner,'transfer',[buyer,1n],15));
  assert.deepEqual(switched.map(e=>e.name),['UseRevoked','Transfer']);
  assert.deepEqual(switched[1].args.toArray(),[owner,buyer,1n]);
  assert.equal(await f.canUse(16),false);
  assert.equal((await f.read('ownerOf',[1n],16))[0],buyer);
  assert.equal((await f.read('balanceOf',[owner],16))[0],0n);
  assert.equal((await f.read('balanceOf',[buyer],16))[0],1n);
  await f.call(owner,'grantUse',[1n,guest,app,action,30n],16,'Unauthorized');
  await f.call(buyer,'grantUse',[1n,guest,app,action,30n],16);
  assert.equal(await f.canUse(17),true);
});
