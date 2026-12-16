import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createVM } from '@ethereumjs/vm';
import { Mainnet, createCustomCommon, Hardfork } from '@ethereumjs/common';
import { createAddressFromString } from '@ethereumjs/util';
import { getBytes, hexlify, Interface } from 'ethers';
import { compile } from '../compile.mjs';
import { checkToken, planDeployment, previewMint } from '../issuer-toolkit/plan.mjs';

const id = x => x.repeat(64);
const req = { network:'talva-devnet-1',chainId:771811,genesis:id('a'),deployerId:id('1'),deployerNonce:'0',
  governorIds:[id('2'),id('3'),id('4')],
  metadata:{name:'Talva Test USD',symbol:'TTUSD',decimals:6,outstandingCapBaseUnits:'1000000000000000'} };
const mint = {recipientId:id('5'),amountBaseUnits:'1000000',expiry:20};
const genesis = req.genesis;
const abi = new Interface(compile().abi);
const toAddr = x => createAddressFromString('0x'+x.slice(-40));
const sha = v => createHash('sha256').update(v).digest('hex');

async function observe(plan) {
  const common = createCustomCommon({chainId:771811}, Mainnet, {hardfork:Hardfork.Shanghai});
  const registered = new Set([req.deployerId,...req.governorIds,mint.recipientId].map(x=>'0x'+x.slice(-40)));
  const vm = await createVM({common,evmOpts:{customPrecompiles:[{
    address:'0x0000000000000000000000000000000000000101',
    function:({data})=>{
      const ret=new Uint8Array(32);
      ret[31]=Number(registered.has('0x'+hexlify(data).slice(-40)));
      return {executionGasUsed:20000n,returnValue:ret};
    }
  }]}});
  const caller = toAddr(req.deployerId);
  const {createdAddress,execResult} = await vm.evm.runCall({caller, data:getBytes('0x'+plan.unsigned.data),gasLimit:8000000n});
  assert.ifError(execResult.exceptionError);
  assert.equal(createdAddress.toString(),plan.token);
  const code = await vm.stateManager.getCode(createdAddress);
  assert.equal(sha(code),plan.runtimeSha256);
  async function read(name,...args){
    const {execResult:r}=await vm.evm.runCall({caller,to:createdAddress,data:getBytes(abi.encodeFunctionData(name,args)),gasLimit:8000000n});
    assert.ifError(r.exceptionError);
    return abi.decodeFunctionResult(name,r.returnValue)[0];
  }
  assert.equal(await read('CAP'),BigInt(req.metadata.outstandingCapBaseUnits));
  assert.equal(await read('name'),req.metadata.name);
  assert.equal(await read('symbol'),req.metadata.symbol);
  assert.equal(await read('decimals'),BigInt(req.metadata.decimals));
  const snapshot = { network:req.network, chainId:req.chainId, genesis, token:plan.token, runtimeCode:hexlify(code),
    metadata:req.metadata, metadataHash:(await read('metadataHash')).slice(2), height:12, deploymentHeight:10,
    deploymentTxId:id('b'),deploymentReceiptStatus:'success',deploymentReceiptKind:'evm-create',
    deploymentSender:req.deployerId, deploymentContractAddress:plan.token, governorIds:req.governorIds,supplyBaseUnits:(await read('totalSupply')).toString(),
    issuerNonce:(await read('issuerNonce')).toString(), recipientId:mint.recipientId,recipientRegistered:true,recipientEligible:true,
    paused:await read('paused') };
  assert.equal((await read('genesis')).slice(2),genesis);
  return {snapshot,read};
}

test('unsigned plan predicts deployed bytecode and mint digest, signs or submits nothing',async ()=>{
  const plan = planDeployment(req,genesis);
  const {snapshot,read} = await observe(plan);
  const out = previewMint(plan,snapshot,mint,genesis);
  assert.equal(out.digest,await read('actionDigest',0,out.recipientHandle,out.amountBaseUnits,out.expiry));
  assert.equal(out.projectedOutstandingSupplyBaseUnits,'1000000');
  assert.deepEqual(out.signatures,[]);
  assert.equal(out.approvalSlotsRequired,2);
  assert.equal(out.signingOrSubmissionPerformed,false);
});

test('exact contract, approved network/runtime/reviewed governors, cap and window are mandatory regardless of ticker',async ()=>{
  const plan = planDeployment(req,genesis);
  const {snapshot} = await observe(plan);
  for (const bad of [
    {...req,genesis:id('b')},{...req,chainId:1},{...req,metadata:{...req.metadata,symbol:'USDT'}},
    {...req,metadata:{...req.metadata,outstandingCapBaseUnits:'1000000000000001'}},
    {...req,governorIds:[id('2'),id('2'),id('4')]}
  ]) assert.throws(()=>planDeployment(bad,genesis));
  for (const bad of [
    {...snapshot,genesis:id('b')},{...snapshot,token:'0x'+'9'.repeat(40)},{...snapshot,runtimeCode:'0x00'},
    {...snapshot,metadata:{...req.metadata,decimals:18}},{...snapshot,metadataHash:id('f')},
    {...snapshot,deploymentReceiptStatus:'pending'},{...snapshot,governorIds:[id('4'),id('3'),id('2')]}
  ]) assert.throws(()=>checkToken(plan,bad,genesis));
  assert.throws(()=>checkToken({...plan,runtimeSha256:id('f')},snapshot,genesis));
  assert.throws(()=>previewMint(plan,{...snapshot,supplyBaseUnits:req.metadata.outstandingCapBaseUnits},mint,genesis));
  assert.throws(()=>previewMint(plan,snapshot,{...mint,expiry:snapshot.height},genesis));
  assert.throws(()=>previewMint(plan,snapshot,{...mint,expiry:snapshot.height+1001},genesis));
  assert.throws(()=>previewMint(plan,{...snapshot,paused:true},mint,genesis));
});

test('CLI prepares, identifies and previews offline from input files',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'talva-issuer-toolkit-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const write=(name,obj)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(obj));return p;};
  const cli=new URL('../issuer-toolkit/cli.mjs',import.meta.url);
  const run=(command,...paths)=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(cli),command,genesis,...paths],{encoding:'utf8'}));
  const plan=run('plan',write('request.json',req));
  const {snapshot}=await observe(plan);
  const p=write('plan.json',plan), s=write('snapshot.json',snapshot);
  assert.equal(run('check',p,s).independentFinalityProof,false);
  assert.equal(run('mint-preview',p,s,write('mint.json',mint)).signatures.length,0);
});
