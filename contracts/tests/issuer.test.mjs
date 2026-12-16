import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { createVM } from '@ethereumjs/vm';
import { Mainnet, createCustomCommon, Hardfork } from '@ethereumjs/common';
import { createAddressFromString } from '@ethereumjs/util';
import { zeroPadValue, toBeHex, getBytes, hexlify, ZeroAddress, id } from 'ethers';
import { compile } from '../compile.mjs';
import { action, issuerMessage, prepare, reconcile } from '../issuer/codec.mjs';

const artifact = compile();
const genesis = 'ab'.repeat(32);
const accounts = Array.from({ length: 6 }, () => {
  const { publicKey, privateKey } = generateKeyPairSync('ml-dsa-65');
  const pk = publicKey.export({ type:'spki',format:'der' }).subarray(-1952);
  const addr = '0x'+createHash('sha256').update('TALVA/account/v1\0').update(pk).digest('hex').slice(-40);
  return { addr, publicKey, key: privateKey };
});
const [adminA,adminB,adminC,user,other,sponsor] = accounts;
const addresses = accounts.slice(0,3).map(a=>a.addr);
const approvals = [{slot:0,key:adminA.key},{slot:1,key:adminB.key}];
const kit = prepare(artifact, genesis, addresses);
const ethAddress = s=>createAddressFromString(s);
function machine(withRegistry=true,chainId=771811) {
  const common = createCustomCommon({ chainId }, Mainnet, { hardfork:Hardfork.Shanghai });
  const wrap = (address, fn)=>({
    address:zeroPadValue(toBeHex(address),20),
    function:({data})=>({executionGasUsed:20000n,returnValue:getBytes(zeroPadValue(fn(hexlify(data))?'0x01':'0x00',32))})
  });
  const lookup = wrap(0x101,h=>h.length===74 && h.startsWith(id('isPQAccount(address)').slice(0,10)+'0'.repeat(24)) &&
    accounts.some(a=>a.addr==='0x'+h.slice(-40)));
  const verifySignature = wrap(0x102,h=>{
    if (h.length!==2+2*(20+32+3309)) return false;
    const account=accounts.find(a=>a.addr===h.slice(0,42));
    return !!account && verify(null,issuerMessage('0x'+h.slice(42,106)),account.publicKey,getBytes('0x'+h.slice(106)));
  });
  return createVM({ common, evmOpts: { customPrecompiles: withRegistry ? [lookup,verifySignature] : [] } });
}
async function deploy(vm, init=kit.deploy) {
  return vm.evm.runCall({caller:ethAddress(adminA.addr), data:getBytes(init), gasLimit:8000000n});
}
async function fixture() {
  const vm=await machine();
  const result=await deploy(vm);
  assert.ifError(result.execResult.exceptionError);
  const contract=result.createdAddress.toString();
  const receipts=[];
  async function call(caller,data,success=true) {
    const {execResult:r}=await vm.evm.runCall({caller:ethAddress(caller.addr), to:ethAddress(contract),data:getBytes(data),gasLimit:8000000n});
    assert.equal(!r.exceptionError,success,'unexpected EVM result '+hexlify(r.returnValue).slice(0,12));
    receipts.push({status:success?'success':'reverted',txId:receipts.length.toString(16).padStart(64,'0'),
      logs:(r.logs??[]).map(([a,ts,d])=>({address:hexlify(a),topics:ts.map(t=>hexlify(t)),data:hexlify(d)}))});
    return hexlify(r.returnValue);
  }
  const read=async(method,...args)=>kit.coder.decodeFunctionResult(method,await call(user,kit.encode(method,...args)))[0];
  const command=(op,target,value,nonce,signers=approvals)=>kit.govern(contract,nonce,op,target,value,100,signers);
  return {call,contract,read,command,receipts};
}

test('deployment requires registered authorities, registry and correct execution chain',async()=>{
  assert.ok((await deploy(await machine(false))).execResult.exceptionError);
  assert.ok((await deploy(await machine(true,1))).execResult.exceptionError);
  const unregistered='0x'+'9'.repeat(40);
  assert.ok((await deploy(await machine(),prepare(artifact,genesis,[adminA.addr,adminB.addr,unregistered]).deploy)).execResult.exceptionError);
});
test('two independent ML-DSA signatures; reject reused, mismatched, malformed, out-of-range or stale signatures',async()=>{
  const {call,command,read,contract}=await fixture();
  const mint=command(action.mint,user.addr,5000n,0);
  const args=kit.coder.decodeFunctionData('govern',mint).toArray();
  for (const [index,value] of [[2,4000n],[5,0],[7,args[6]],[6,'0x00'],[3,1001]]) {
    const a=[...args];a[index]=value;await call(adminA,kit.encode('govern',...a),false);
  }
  const cross=prepare(artifact,'ac'.repeat(32),addresses);
  await call(adminA,cross.govern(contract,0,0,user.addr,5000,100,approvals),false);
  assert.equal(await read('issuerNonce'),0n);
  await call(adminA,mint);
  await call(adminA,mint,false);
  await call(adminB,command(action.rotate,other.addr,0,1));
  await call(adminB,command(action.mint,user.addr,200n,2),false);
  const next=prepare(artifact,genesis,[other.addr,adminB.addr,adminC.addr]);
  await call(adminB,next.govern(contract,2,0,user.addr,3,100,[{slot:0,key:other.key},approvals[1]]));
  assert.equal(await read('balanceOf',user.addr),5003n);
});
test('ERC-20 transfer, restricted approvals, pause/freeze/allowlist, burn and event reconciliation',async()=>{
  const {call,command,read,receipts,contract}=await fixture();
  let n=0;
  const govern=(op,t,v)=>call(adminA,command(op,t,v,n++));
  await govern(action.mint,user.addr,10000);
  await call(user,kit.encode('transfer',other.addr,4000));
  await call(user,kit.encode('approve',other.addr,800));
  await call(user,kit.encode('approve',other.addr,1000),false);
  await call(other,kit.encode('transferFrom',user.addr,other.addr,801),false);
  await call(other,kit.encode('transferFrom',user.addr,other.addr,700));
  await govern(action.freeze,other.addr,1);
  await call(user,kit.encode('transfer',other.addr,1),false);
  await govern(action.freeze,other.addr,0);
  await govern(action.pause,ZeroAddress,1);
  await call(other,kit.encode('transfer',user.addr,1),false);
  await call(user,kit.encode('approve',other.addr,0));
  await govern(action.pause,ZeroAddress,0);
  await govern(action.requireAllowlist,ZeroAddress,1);
  await call(user,kit.encode('transfer',other.addr,1),false);
  await govern(action.allow,user.addr,1);
  await govern(action.allow,other.addr,1);
  await call(user,kit.encode('burn',100));
  assert.equal(await read('totalSupply'),9900n);
  const state=reconcile(kit.coder,contract,receipts);
  assert.equal(state.supply,9900n);
  assert.equal(state.balances.get(user.addr),5200n);
  assert.equal(state.balances.get(other.addr),4700n);
  assert.throws(()=>reconcile(kit.coder,contract,[...receipts,receipts[0]]));
});
test('two-leg token payment is atomic, no standing allowance',async()=>{
  const {call,command,read}=await fixture();
  await call(adminA,command(action.mint,user.addr,501,0));
  await call(user,kit.encode('sponsoredTransfer',other.addr,500,sponsor.addr,2),false);
  assert.equal(await read('balanceOf',other.addr),0n);
  await call(user,kit.encode('sponsoredTransfer',other.addr,500,sponsor.addr,1));
  assert.equal(await read('balanceOf',sponsor.addr),1n);
  assert.equal(await read('balanceOf',user.addr),0n);
  assert.equal(await read('allowance',user.addr,sponsor.addr),0n);
});
