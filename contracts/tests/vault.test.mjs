import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Mainnet,createCustomCommon,Hardfork} from '@ethereumjs/common';
import {createVM} from '@ethereumjs/vm';
import {createBlock} from '@ethereumjs/block';
import {createAccount,createAddressFromString} from '@ethereumjs/util';
import {Interface,id,getBytes,concat} from 'ethers';
import {compile} from '../compile.mjs';

const artifact=compile(true), codec=new Interface(artifact.abi);
const [owner,heir,other]=['1','2','3'].map(c=>'0x'+c.repeat(40));
const addr=createAddressFromString;
async function setup(chainId=771811){
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const registered=new Set([owner,heir]);
  const registry={address:'0x'+'101'.padStart(40,'0'),function:({data})=>{
    const h=Buffer.from(data).toString('hex');
    const valid=h.slice(0,32)===id('isPQAccount(address)').slice(2,10)+'0'.repeat(24) && registered.has('0x'+h.slice(32));
    return {executionGasUsed:3000n,returnValue:Buffer.concat([Buffer.alloc(31),Buffer.of(+valid)])};
  }};
  const vm=await createVM({common,evmOpts:{customPrecompiles:[registry]}});
  await vm.stateManager.putAccount(addr(owner),createAccount({balance:10000n}));
  const block=t=>createBlock({header:{number:100n,timestamp:BigInt(t)}},{common});
  const balance=async a=>(await vm.stateManager.getAccount(addr(a)))?.balance??0n;
  let to;
  async function deploy({recipient=heir,amount=350,delay=3600,mode=0}={}){
    const init=concat(['0x'+artifact.bytecode,codec.encodeDeploy([recipient,amount,delay,mode])]);
    const result=await vm.evm.runCall({caller:addr(owner),block:block(100),value:350n,gasLimit:3000000n,data:getBytes(init)});
    to=result.createdAddress;
    return !result.execResult.exceptionError;
  }
  async function call(who,method,t,ok){
    const result=await vm.evm.runCall({caller:addr(who),to,block:block(t),gasLimit:1000000n,data:getBytes(codec.encodeFunctionData(method))});
    assert.equal(!result.execResult.exceptionError,ok,method+' at '+t);
  }
  return {deploy,balance,call,registered};
}

test('vault requires devnet, PQ endpoints, exact value and bounded delay',async()=>{
  assert.equal(await (await setup(1)).deploy(),false);
  const {deploy,balance,registered}=await setup();
  for(const terms of [{recipient:other},{recipient:owner},{delay:3599},{delay:315360001},{amount:349},{mode:2}])
    assert.equal(await deploy(terms),false);
  registered.delete(owner);
  assert.equal(await deploy(),false);
  assert.equal(await balance(owner),10000n);
});
test('exact maturity, fixed destination, registry recheck, no automatic execution or second spend',async()=>{
  const {deploy,call,balance,registered}=await setup();
  assert.equal(await deploy(),true);
  await call(owner,'checkIn',200,false);
  await call(heir,'claim',3699,false);
  await call(other,'claim',3700,false);
  registered.delete(heir);
  await call(heir,'claim',3700,false);
  assert.equal(await balance(heir),0n);
  registered.add(heir);
  await call(heir,'claim',3700,true);
  await call(heir,'claim',3701,false);
  await call(owner,'cancel',3701,false);
  assert.equal(await balance(owner),9650n);
  assert.equal(await balance(heir),350n);
});
test('cancellation refunds owner, even after deadline if still unclaimed',async()=>{
  for(const t of [200,3701]){
    const {deploy,call,balance}=await setup();
    assert.equal(await deploy(),true);
    await call(heir,'cancel',t,false);
    await call(owner,'cancel',t,true);
    await call(owner,'cancel',t,false);
    await call(heir,'claim',4000,false);
    assert.equal(await balance(owner),10000n);
  }
});
test('explicit inactivity check-in postpones claim; no late check-in',async()=>{
  const {deploy,call,balance}=await setup();
  assert.equal(await deploy({mode:1}),true);
  await call(heir,'checkIn',200,false);
  await call(owner,'checkIn',500,true);
  await call(heir,'claim',3700,false);
  await call(owner,'checkIn',4100,false);
  await call(heir,'claim',4100,true);
  assert.equal(await balance(heir),350n);
});
