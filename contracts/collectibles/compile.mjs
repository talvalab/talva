import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {getCreateAddress, Interface} from 'ethers';
import solc from 'solc';

export const chainId = 771811;
export const network = 'talva-devnet-1';
const sourceName = 'TalvaPublicCollectible.sol';
const registryPackage = '@openzeppelin/contracts';
const registryPackageVersion = '5.4.0';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sha256 = hex => digest(Buffer.from(hex,'hex'));
const isHex32 = x => typeof x==='string' && /^[0-9a-f]{64}$(?![\s\S])/.test(x) && !/^0+$/.test(x);
const accountId = x => isHex32(x) && !x.endsWith('0'.repeat(40));
const handle = x => '0x'+x.slice(-40);
const boundedNonce = x => typeof x==='string' && /^(0|[1-9][0-9]{0,19})$(?![\s\S])/.test(x) && BigInt(x) < (1n<<64n)-1n;

export function compileCollectible() {
  const packageRoot = new URL('../node_modules/@openzeppelin/contracts/',import.meta.url);
  const packageMeta = JSON.parse(readFileSync(new URL('package.json',packageRoot),'utf8'));
  if (packageMeta.name!==registryPackage || packageMeta.version!==registryPackageVersion
      || !/^0\.8\.35\+/.test(solc.version())) throw new Error('Use the locked Shanghai-compatible compiler and dependencies.');
  const source = readFileSync(new URL(sourceName,import.meta.url),'utf8');
  const settings = {
    optimizer:{enabled:true,runs:200}, evmVersion:'shanghai', metadata:{bytecodeHash:'none'},
    outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}},
  };
  const sourceByPath = {[sourceName]:digest(source)};
  const result = JSON.parse(solc.compile(JSON.stringify({
    language:'Solidity', sources:{[sourceName]:{content:source}}, settings,
  }),{import:path=>{
    const match = /^@openzeppelin\/contracts\/((?:[A-Za-z][A-Za-z0-9_-]*\/)*[A-Za-z][A-Za-z0-9_-]*\.sol)$(?![\s\S])/.exec(path);
    if (!match) return {error:'Unexpected imported source.'};
    try {
      const contents = readFileSync(new URL(match[1],packageRoot),'utf8');
      sourceByPath[path] = digest(contents);
      return {contents};
    } catch { return {error:'Locked dependency missing.'}; }
  }}));
  const errors = result.errors?.filter(e=>e.severity==='error')??[];
  if (errors.length) throw new Error(errors.map(e=>e.formattedMessage).join('\n'));
  const {abi,evm} = result.contracts[sourceName].TalvaPublicCollectible;
  return Object.freeze({
    chainId, devnetOnly:true, compiler:solc.version(), standard:'ERC-721 + ERC-721 metadata (TALVA address policy)',
    openZeppelinVersion:registryPackageVersion,
    sourceTreeSha256:digest(JSON.stringify(Object.entries(sourceByPath).sort(([a],[b])=>a<b?-1:a>b?1:0))),
    abi, bytecode:evm.bytecode.object, runtimeTemplate:evm.deployedBytecode.object,
  });
}

function exactFields(record,names) {
  return record && typeof record==='object' && !Array.isArray(record) &&
    Object.keys(record).length===names.length && names.every(key=>Object.hasOwn(record,key));
}

export function initCode(artifact, metadata) {
  if (!exactFields(metadata,['name','symbol','maxSupply','metadataDirectoryCID'])) throw new Error('Unexpected collection fields.');
  const {name,symbol,maxSupply,metadataDirectoryCID} = metadata;
  if (typeof name!=='string' || !/^[ -~]{1,64}$(?![\s\S])/.test(name) || name!==name.trim()
    || typeof symbol!=='string' || !/^[A-Z][A-Z0-9]{1,9}$(?![\s\S])/.test(symbol)
    || !Number.isSafeInteger(maxSupply) || maxSupply<1 || maxSupply>10000
    || typeof metadataDirectoryCID!=='string'
    || !/^bafybei[a-h][a-z2-7]{50}[aeimquy4]$(?![\s\S])/.test(metadataDirectoryCID)) {
    throw new Error('Invalid collection fields (name, symbol, cap or canonical metadata directory CID).');
  }
  return artifact.bytecode+new Interface(artifact.abi).encodeDeploy([name,symbol,maxSupply,metadataDirectoryCID]).slice(2);
}

let compiled;
export function planCollectibleDeployment(request,trustedGenesis) {
  if (!exactFields(request,['network','chainId','genesis','deployerId','deployerNonce','metadata'])) {
    throw new Error('Unexpected deployment fields.');
  }
  if (request.network!==network || request.chainId!==chainId || !isHex32(trustedGenesis)
    || request.genesis!==trustedGenesis) throw new Error('Wrong or unpinned development chain.');
  const {deployerId,deployerNonce} = request;
  if (!accountId(deployerId) || !boundedNonce(deployerNonce)) throw new Error('Invalid deployer or nonce.');
  const artifact = compiled??=compileCollectible();
  const data = initCode(artifact,request.metadata);
  const {name,symbol,maxSupply,metadataDirectoryCID} = request.metadata;
  const plan = {version:1,purpose:'devnet-only-unsigned-deployment',template:'public-collectible',network,chainId,
    genesis:trustedGenesis,deployerId,deployerNonce,
    contract:getCreateAddress({from:handle(deployerId),nonce:BigInt(deployerNonce)}).toLowerCase(),
    metadata:{name,symbol,maxSupply,metadataDirectoryCID},openZeppelinVersion:artifact.openZeppelinVersion,
    compiler:artifact.compiler,sourceTreeSha256:artifact.sourceTreeSha256,initCodeSha256:sha256(data),
    unsigned:{kind:'evm-create',sender:deployerId,nonce:deployerNonce,to:'',value:'0',data}};
  return {...plan,approvalFingerprint:digest('TALVA/public-collectible/deployment/v1\0'+JSON.stringify(plan))};
}
