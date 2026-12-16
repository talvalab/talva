// Disposable in-memory EVM only. Test handles are not native signing identities.
import assert from 'node:assert/strict';
import {Mainnet,createCustomCommon,Hardfork} from '@ethereumjs/common';
import {createVM} from '@ethereumjs/vm';
import {createBlock} from '@ethereumjs/block';
import {createAccount,createAddressFromString} from '@ethereumjs/util';
import {Interface,id,getBytes,concat,hexlify} from 'ethers';
import {buildAutomation} from './artifacts.mjs';

const contracts=buildAutomation();
const address=createAddressFromString;
const selector=id('isPQAccount(address)').slice(2,10)+'0'.repeat(24);
export const startBalance=100n*10n**18n;
export const handles=Array.from({length:15},(_,i)=>'0x'+(i+1).toString(16).repeat(40));
export const sponsor=handles[0],council=handles.slice(1,10);
export const [payee,executor,relayer,partner,other]=handles.slice(10);

export async function sandbox({chainId=771811,registry=true}={}){
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const accounts=new Set(handles);
  const lookup={address:'0x'+'101'.padStart(40,'0'),function:({data})=>{
    const h=hexlify(data).slice(2);
    const found=h.length===72&&h.startsWith(selector)&&accounts.has('0x'+h.slice(32));
    return {executionGasUsed:3000n,returnValue:Buffer.concat([Buffer.alloc(31),Buffer.of(+found)])};
  }};
  const vm=await createVM({common,evmOpts:{customPrecompiles:registry?[lookup]:[]}});
  for(const a of accounts)await vm.stateManager.putAccount(address(a),createAccount({balance:startBalance}));
  let now=100;
  const advance=t=>{
    assert.ok(Number.isSafeInteger(t)&&t>=now,'clock must be monotonic');
    now=t;
  };
  const balance=async a=>(await vm.stateManager.getAccount(typeof a==='string'?address(a):a))?.balance??0n;
  const markAsContract=async a=>vm.stateManager.putCode(address(a),Uint8Array.of(0));
  async function invoke(abi,caller,to,data,value,method,error){
    // Advance virtual seconds and block heights together for boundary tests only.
    const block=createBlock({header:{number:BigInt(now),timestamp:BigInt(now)}},{common});
    const result=await vm.evm.runCall({caller:address(caller),to,block,value,
      gasLimit:3000000n,data:getBytes(data)});
    const {exceptionError,returnValue,logs=[]}=result.execResult;
    if(error){
      assert.equal(exceptionError?.error,'revert',method+' should have reverted');
      assert.equal(logs.length,0,'reverts discard events');
      const reason=abi.parseError(hexlify(returnValue));
      assert.equal(reason?.name,error,method+' revert');
      return {};
    }
    assert.equal(exceptionError,undefined,method+' error '+exceptionError?.error+' '+hexlify(returnValue).slice(0,14));
    const events=logs.map(([,topics,data])=>abi.parseLog({topics:topics.map(t=>hexlify(t)),data:hexlify(data)}));
    return {created:result.createdAddress,events,raw:returnValue};
  }
  async function deploy(name,args=[],value=0n,error){
    const artifact=contracts[name],abi=new Interface(artifact.abi);
    const init=concat(['0x'+artifact.bytecode,abi.encodeDeploy(args)]);
    const {created,events}=await invoke(abi,sponsor,undefined,init,value,name,error);
    if(error)return;
    const call=async (who,method,args=[],value=0n,error)=>{
      const data=abi.encodeFunctionData(method,args);
      const {events,raw}=await invoke(abi,who,created,data,value,method,error);
      if(!error)return {events,result:abi.decodeFunctionResult(method,raw)};
    };
    const read=async (method,...args)=>{
      const {result}=await call(relayer,method,args);
      return result.length===1?result[0]:result;
    };
    return {to:created.toString(),events,call,read,balance:()=>balance(created)};
  }
  return {deploy,advance,balance,accounts,markAsContract};
}
