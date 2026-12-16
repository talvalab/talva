import {createHash} from 'node:crypto';
import {getCreateAddress} from 'ethers';
import {compileFixedSupply,fixedSupplyInitCode} from './compile.mjs';

const NETWORK = 'talva-devnet-1';
const CHAIN_ID = 771811;
const DOMAIN = 'TALVA/public-fixed/deployment/v1\0';
const sha256 = data => createHash('sha256').update(data).digest('hex');
const hex32 = value => typeof value === 'string' && value.length === 64 &&
  /^[a-f0-9]+$/.test(value) && value !== '0'.repeat(64);
const accountId = value => hex32(value) && !value.endsWith('0'.repeat(40));
const nonce = value => typeof value === 'string' && value.length <= 20 &&
  /^(0|[1-9][0-9]*)$/.test(value) && BigInt(value).toString() === value && BigInt(value) < (1n<<64n)-1n;
const handle = value => '0x'+value.slice(-40);
function requireFields(object,keys) {
  if (!object || typeof object !== 'object' || Array.isArray(object) || Object.keys(object).length !== keys.length ||
    !keys.every(k=>Object.hasOwn(object,k))) throw new Error('Unexpected public token request fields.');
}

let compiled;
export function planDeployment(request,trustedGenesis) {
  requireFields(request,['network','chainId','genesis','deployerId','deployerNonce','recipientId','metadata']);
  if (request.network !== NETWORK || request.chainId !== CHAIN_ID || !hex32(trustedGenesis) ||
      request.genesis !== trustedGenesis) throw new Error('Wrong or unpinned development chain.');
  const {deployerId,deployerNonce,recipientId} = request;
  if (!accountId(deployerId) || !accountId(recipientId) || !nonce(deployerNonce) ||
    (deployerId !== recipientId && handle(deployerId) === handle(recipientId))) {
    throw new Error('Invalid deployer, recipient or nonce.');
  }
  requireFields(request.metadata,['name','symbol','decimals','supplyBaseUnits']);
  const {name,symbol,decimals,supplyBaseUnits} = request.metadata;
  const metadata = {name,symbol,decimals,supplyBaseUnits};
  const artifact = compiled ??= compileFixedSupply();
  const data = fixedSupplyInitCode(artifact,{...metadata,recipient:handle(recipientId)}).slice(2);
  const plan = {
    version:1,
    purpose:'devnet-only-unsigned-deployment',
    template:'public-fixed',
    network:NETWORK,
    chainId:CHAIN_ID,
    genesis:trustedGenesis,
    token:getCreateAddress({from:handle(deployerId),nonce:BigInt(deployerNonce)}).toLowerCase(),
    deployerId,
    deployerNonce,
    recipientId,
    recipientHandle:handle(recipientId),
    metadata,
    sourceHash:artifact.sourceHash,
    compiler:artifact.compiler,
    initCodeSha256:sha256(Buffer.from(data,'hex')),
    unsigned:{kind:'evm-create',sender:deployerId,nonce:deployerNonce,to:'',value:'0',data},
  };
  return {...plan,approvalFingerprint:sha256(DOMAIN+JSON.stringify(plan))};
}
