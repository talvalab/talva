import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {createVM} from '@ethereumjs/vm';
import {Mainnet,createCustomCommon,Hardfork} from '@ethereumjs/common';
import {createAddressFromString,createAccount} from '@ethereumjs/util';
import {Interface,getBytes,hexlify,id,zeroPadValue,ZeroAddress} from 'ethers';
import solc from 'solc';
import {chainId,compileCollectible,initCode,planCollectibleDeployment} from '../collectibles/compile.mjs';

const artifact = compileCollectible();
const iface = new Interface(artifact.abi);
const addr = n=>'0x'+n.toString(16).padStart(40,'0');
const address = createAddressFromString;
const [issuer,alice,bob,operator,unregistered] = [16,17,18,19,20].map(addr);
const registered = new Set([issuer,alice,bob,operator]);
const metadataDirectoryCID = 'bafybeiapb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4hq6dypb4';
const metadata = {name:'Fixture Collection',symbol:'NFC',maxSupply:2,metadataDirectoryCID};
const gasLimit = 8_000_000n;
const init = (params=metadata)=>'0x'+initCode(artifact,params);
const tokenSafeTransfer = 'safeTransferFrom(address,address,uint256)';
const dataSafeTransfer = 'safeTransferFrom(address,address,uint256,bytes)';

const receiverFixture = `
pragma solidity 0.8.35;
contract GoodReceiver {
    event Received(address operator, address from, uint256 tokenId, bytes data);
    function onERC721Received(address operator,address from,uint256 tokenId,bytes calldata data) external returns (bytes4) {
        emit Received(operator,from,tokenId,data);
        return 0x150b7a02;
    }
}
contract UnsupportedReceiver {
    function onERC721Received(address,address,uint256,bytes calldata) external pure returns(bytes4) {
        return 0;
    }
}`;
const receiverContracts=JSON.parse(solc.compile(JSON.stringify({
  language:'Solidity',sources:{'Receiver.sol':{content:receiverFixture}},
  settings:{evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}},
}))).contracts['Receiver.sol'];

async function machine({selectedChainId=chainId, registry=true, value='0x01'}={}) {
  const common=createCustomCommon({chainId:selectedChainId},Mainnet,{hardfork:Hardfork.Shanghai});
  const isPQ={address:addr(0x101),function:({data})=>{
    const hex=hexlify(data);
    const expected=id('isPQAccount(address)').slice(0,10)+'0'.repeat(24);
    const registeredCall=hex.length===74&&hex.startsWith(expected)&&registered.has('0x'+hex.slice(-40));
    return {executionGasUsed:3000n,returnValue:getBytes(zeroPadValue(registeredCall?value:'0x00',32))};
  }};
  return createVM({common,evmOpts:{customPrecompiles:registry?[isPQ]:[]}});
}

async function deploy(vm, bytecode=init(), from=issuer) {
  return vm.evm.runCall({caller:address(from),data:getBytes(bytecode),gasLimit});
}

async function fixture() {
  const vm=await machine();
  const result=await deploy(vm);
  assert.ifError(result.execResult.exceptionError);
  async function call(from,name,args=[],expect=true) {
    const {execResult}=await vm.evm.runCall({caller:address(from),to:result.createdAddress,
      data:getBytes(iface.encodeFunctionData(name,args)),gasLimit});
    assert.equal(!execResult.exceptionError,expect,name);
    return execResult;
  }
  async function read(name,...args) {
    return iface.decodeFunctionResult(name,(await call(issuer,name,args)).returnValue)[0];
  }
  async function receiver(key) {
    const data=receiverContracts[key];
    const result=await deploy(vm,'0x'+data.evm.bytecode.object);
    assert.ifError(result.execResult.exceptionError);
    return [result.createdAddress.toString(),new Interface(data.abi)];
  }
  return {vm,call,read,receiver};
}

function log(abi, raw) {
  return abi.parseLog({topics:raw[1].map(hexlify),data:hexlify(raw[2])});
}

test('Shanghai compiler uses official pinned OZ and exact offline review; predicted CREATE matches deployed bytecode',async()=>{
  assert.equal(artifact.openZeppelinVersion,'5.4.0');
  assert.equal(artifact.chainId,771811);
  assert.match(artifact.sourceTreeSha256,/^[0-9a-f]{64}$/);
  const genesis='1a'.repeat(32),deployerId='11'.repeat(12)+issuer.slice(2);
  const request={network:'talva-devnet-1',chainId,genesis,deployerId,deployerNonce:'3',metadata};
  const p=planCollectibleDeployment(request,genesis);
  assert.equal(p.unsigned.data,init().slice(2));
  assert.equal(p.initCodeSha256,createHash('sha256').update(Buffer.from(p.unsigned.data,'hex')).digest('hex'));
  assert.equal(p.unsigned.sender,deployerId);
  assert.equal(p.unsigned.nonce,'3');
  assert.equal(p.unsigned.value,'0');
  assert.equal(p.approvalFingerprint,planCollectibleDeployment({...request,metadata:Object.fromEntries(Object.entries(metadata).reverse())},genesis).approvalFingerprint);
  for (const changed of [{deployerNonce:'4'},{deployerId:'22'.repeat(12)+issuer.slice(2)},{metadata:{...metadata,maxSupply:3}}]) {
    assert.notEqual(planCollectibleDeployment({...request,...changed},genesis).approvalFingerprint,p.approvalFingerprint);
  }
  assert.throws(()=>planCollectibleDeployment(request,'2a'.repeat(32)));
  for (const bad of [{chainId:'771811'},{genesis:'00'.repeat(32)},{deployerId:issuer},{deployerNonce:'01'},
    {deployerNonce:'18446744073709551615'},{deployerNonce:'1\n'},{privacy:true}]) {
    assert.throws(()=>planCollectibleDeployment({...request,...bad},genesis));
  }
  const vm=await machine();
  await vm.stateManager.putAccount(address(issuer),createAccount({nonce:3n,balance:0n}));
  const r=await deploy(vm,'0x'+p.unsigned.data);
  assert.ifError(r.execResult.exceptionError);
  assert.equal(r.createdAddress.toString(),p.contract);
});

test('constructor rejects nondevnet, missing or malformed PQ registry, and invalid collection configuration',async()=>{
  for (const opts of [{selectedChainId:1},{registry:false},{value:'0x02'}]) {
    assert.ok((await deploy(await machine(opts))).execResult.exceptionError);
  }
  assert.ok((await deploy(await machine(),init(),unregistered)).execResult.exceptionError);
  for (const override of [{name:' Fixture'},{name:'Fixture\n'},{symbol:'nfc'},{symbol:'9RC'},
    {maxSupply:0},{maxSupply:10001},{metadataDirectoryCID:metadataDirectoryCID+'/'},
    {metadataDirectoryCID:metadataDirectoryCID.toUpperCase()},{metadataDirectoryCID:metadataDirectoryCID.slice(0,-1)+'b'},
    {metadataDirectoryCID:'https://example.test/metadata'}]) {
    assert.throws(()=>init({...metadata,...override}));
    const m={...metadata,...override};
    const data=artifact.bytecode+iface.encodeDeploy([m.name,m.symbol,m.maxSupply,m.metadataDirectoryCID]).slice(2);
    assert.ok((await deploy(await machine(),'0x'+data)).execResult.exceptionError);
  }
});

test('standard ERC165/core/metadata discovery; mint cap, immutable URI and issuer controls',async()=>{
  const {call,read}=await fixture();
  for (const interfaceId of ['0x01ffc9a7','0x80ac58cd','0x5b5e139f']) assert.equal(await read('supportsInterface',interfaceId),true);
  for (const interfaceId of ['0xffffffff','0x780e9d63','0xd9b67a26']) assert.equal(await read('supportsInterface',interfaceId),false);
  await call(issuer,'ownerOf',[9],false);
  await call(issuer,'balanceOf',[ZeroAddress],false);
  await call(issuer,'tokenURI',[1],false);
  await call(alice,'mint',[alice],false);
  await call(issuer,'mint',[unregistered],false);
  await call(issuer,'mint',[ZeroAddress],false);
  assert.equal(await read('issuer'),issuer);
  assert.equal(await read('maxSupply'),2n);
  assert.equal(await read('minted'),0n);
  assert.equal(await read('name'),metadata.name);
  assert.equal(await read('symbol'),metadata.symbol);
  assert.equal(await read('metadataDirectoryCID'),metadataDirectoryCID);
  const r=await call(issuer,'mint',[alice]);
  const e=log(iface,r.logs[0]);
  assert.deepEqual(e.args.toArray(),[ZeroAddress,alice,1n]);
  await call(issuer,'mint',[bob]);
  await call(issuer,'mint',[issuer],false);
  assert.equal(await read('ownerOf',1),alice);
  assert.equal(await read('ownerOf',2),bob);
  assert.equal(await read('balanceOf',alice),1n);
  assert.equal(await read('tokenURI',2),'ipfs://'+metadataDirectoryCID+'/2');
  assert.ok(['burn','upgradeTo','setBaseURI','transferOwnership','bridgeMint','pause'].every(n=>!iface.hasFunction(n)));
});

test('transfer and approval lifecycle uses standard events, clears token approval and honors PQ recipient restriction',async()=>{
  const {call,read}=await fixture();
  await call(issuer,'mint',[alice]);
  await call(operator,'transferFrom',[alice,bob,1],false);
  await call(issuer,'transferFrom',[alice,bob,1],false);
  await call(alice,'approve',[unregistered,1],false);
  await call(alice,'setApprovalForAll',[unregistered,true],false);
  const r=await call(alice,'approve',[operator,1]);
  assert.deepEqual(log(iface,r.logs[0]).args.toArray(),[alice,operator,1n]);
  await call(operator,'transferFrom',[bob,bob,1],false);
  await call(operator,'transferFrom',[alice,unregistered,1],false);
  await call(operator,'transferFrom',[alice,ZeroAddress,1],false);
  assert.equal(await read('getApproved',1),operator);
  await call(operator,tokenSafeTransfer,[alice,bob,1]);
  assert.equal(await read('getApproved',1),ZeroAddress);
  assert.equal(await read('ownerOf',1),bob);
  assert.equal(await read('balanceOf',alice),0n);
  assert.equal(await read('balanceOf',bob),1n);
  assert.equal(await read('tokenURI',1),'ipfs://'+metadataDirectoryCID+'/1');
  const global=await call(bob,'setApprovalForAll',[operator,true]);
  assert.deepEqual(log(iface,global.logs[0]).args.toArray(),[bob,operator,true]);
  assert.equal(await read('isApprovedForAll',bob,operator),true);
  await call(bob,'setApprovalForAll',[operator,false]);
  await call(operator,'transferFrom',[bob,alice,1],false);
  assert.equal(await read('isApprovedForAll',bob,operator),false);
});

test('standard safe receiver hook carries user data; a non-accepting contract leaves token, approval and mint count unchanged',async()=>{
  const {call,read,receiver}=await fixture();
  const [accept,acceptABI]=await receiver('GoodReceiver');
  const [reject]=await receiver('UnsupportedReceiver');
  await call(issuer,'mint',[reject],false);
  assert.equal(await read('minted'),0n);
  await call(issuer,'mint',[alice]);
  await call(alice,'approve',[operator,1]);
  await call(operator,dataSafeTransfer,[alice,reject,1,'0x0123'],false);
  assert.equal(await read('ownerOf',1),alice);
  assert.equal(await read('getApproved',1),operator);
  const r=await call(operator,dataSafeTransfer,[alice,accept,1,'0x0123']);
  assert.equal(r.logs.length,2);
  assert.deepEqual(log(acceptABI,r.logs[1]).args.toArray(),[operator,alice,1n,'0x0123']);
  assert.equal(await read('balanceOf',accept),1n);
  assert.equal((await read('ownerOf',1)).toLowerCase(),accept);
  assert.equal(await read('getApproved',1),ZeroAddress);
});
