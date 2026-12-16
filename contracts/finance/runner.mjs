import assert from 'node:assert/strict';
import {Interface,AbiCoder,concat,keccak256,toUtf8Bytes} from 'ethers';
import {compileFinance} from './compile.mjs';

const compiled=compileFinance();
export const supply=10n**12n;
export const tokenArgs=(owner,units=supply)=>['Development Asset','TFX',6,units,owner];
const coder=AbiCoder.defaultAbiCoder();
export const commitment=(registry,who,label,salt)=>keccak256(coder.encode(
  ['uint256','address','address','bytes32','bytes32'],[771811,registry,who,keccak256(toUtf8Bytes(label)),salt]));

// Compare full ABI encodings, including indexed parameters and the emitting contract.
export function event(receipt,instance,name,args){
  const expected=instance.abi.encodeEventLog(instance.abi.getEvent(name),args);
  assert.equal(receipt.logs.filter(log=>log.address===instance.to&&log.data===expected.data&&
    log.topics.length===expected.topics.length&&log.topics.every((t,i)=>t===expected.topics[i])).length,1,name);
}

export function finance(context){
  const owner=context.handles[0];
  async function run(instance,from,data,value,reason){
    const r=await context.execute({from,to:instance.to,data,value});
    if(reason){
      assert.equal(r.status,'reverted','Expected '+reason);
      assert.equal(r.logs?.length??0,0,'No events on revert');
      assert.equal(instance.abi.parseError(r.output)?.name,reason);
    }else{
      assert.equal(r.status,'success','Unexpected revert '+r.output?.slice(0,10));
    }
    return r;
  }
  async function deploy(name,args=[],value=0n,reason){
    const artifact=compiled[name],abi=new Interface(artifact.abi);
    const r=await run({abi},owner,concat(['0x'+artifact.bytecode,abi.encodeDeploy(args)]),value,reason);
    if(reason)return r;
    assert.match(r.contractAddress,/^0x[0-9a-f]{40}$/);
    assert.equal(r.output,await context.code(r.contractAddress),'Runtime differs from creation output');
    return {name,to:r.contractAddress,abi,created:r};
  }
  async function call(instance,from,method,args=[],value=0n,reason){
    return run(instance,from,instance.abi.encodeFunctionData(method,args),value,reason);
  }
  async function read(instance,method,...args){
    const r=await call(instance,owner,method,args);
    const values=instance.abi.decodeFunctionResult(method,r.output);
    return values.length===1?values[0]:Array.from(values);
  }
  async function approve(token,who,instance,amount){
    const r=await call(token,who,'approve',[instance.to,amount]);
    event(r,token,'Approval',[who,instance.to,amount]);
  }
  return {...context,deploy,call,read,approve};
}
