// EthereumJS-only tests. The registry below stands in for the devnet precompile.
// No proof checking, signature generation, fees or ledger consensus occur here.
import assert from 'node:assert/strict';
import {createVM} from '@ethereumjs/vm';
import {Mainnet,createCustomCommon,Hardfork} from '@ethereumjs/common';
import {createBlock} from '@ethereumjs/block';
import {createAccount,createAddressFromString as addr} from '@ethereumjs/util';
import {id,getBytes,hexlify} from 'ethers';

export const handles=Array.from({length:16},(_,i)=>'0x'+(i+1).toString(16).padStart(2,'0').repeat(20));
const query=id('isPQAccount(address)').slice(2,10)+'0'.repeat(24);
export async function fixture({chainId=771811,registryEnabled=true}={}){
  const common=createCustomCommon({chainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const registered=new Set(handles);
  const registry={address:'0x'+'101'.padStart(40,'0'),function:({data})=>{
    const input=Buffer.from(data).toString('hex');
    const recognized=input.length===72&&input.startsWith(query)&&registered.has('0x'+input.slice(32));
    return {executionGasUsed:3000n,returnValue:Buffer.concat([Buffer.alloc(31),Buffer.of(+recognized)])};
  }};
  const vm=await createVM({common,evmOpts:{customPrecompiles:registryEnabled?[registry]:[]}});
  for(const h of handles) await vm.stateManager.putAccount(addr(h),createAccount({balance:100n*10n**18n}));
  let height=100;
  async function execute({from,to,data,value}){
    const block=createBlock({header:{number:BigInt(height),timestamp:10000n+BigInt(height)}},{common});
    const result=await vm.evm.runCall({caller:addr(from),to:to?addr(to):undefined,block,value,gasLimit:5000000n,data:getBytes(data)});
    const {exceptionError,returnValue,logs=[]}=result.execResult;
    if(exceptionError) assert.equal(exceptionError.error,'revert','Unexpected execution failure');
    return {height,status:exceptionError?'reverted':'success',output:hexlify(returnValue),
      contractAddress:result.createdAddress?.toString(),
      logs:logs.map(([a,topics,bytes])=>({address:hexlify(a),topics:topics.map(t=>hexlify(t)),data:hexlify(bytes)}))};
  }
  return {handles,registered,execute,async balance(h){return (await vm.stateManager.getAccount(addr(h)))?.balance??0n},
    async code(h){return hexlify(await vm.stateManager.getCode(addr(h)))},
    async advance(n){assert.ok(Number.isSafeInteger(n)&&n>=height);height=n;}};
}
