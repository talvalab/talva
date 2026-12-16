// All amounts crossing the UI boundary are canonical decimal strings.
export const NETWORK='talva-devnet-1', CHAIN_ID='771811';
const CAP=1_000_000_000n*10n**18n;
const requireValue=(valid,why)=>{if(!valid)throw Error(why)};

async function checksum(text){
  const out=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(out).slice(0,5),n=>n.toString(16).padStart(2,'0')).join('');
}

export async function validateAddress(address){
  requireValue(typeof address==='string'&&/^tlvdev1[0-9a-f]{74}$/.test(address),'Enter the complete 81-character TLV devnet address.');
  requireValue(await checksum(address.slice(0,71))===address.slice(71),'Address checksum mismatch.');
  requireValue(BigInt('0x'+address.slice(31,71))>65535n,'That account handle is reserved.');
  return address;
}

export async function example(){
  const prefix='tlvdev1'+'1234567890abcdef'.repeat(4);
  return prefix+await checksum(prefix);
}

export function formatAmount(atlv){
  requireValue(typeof atlv==='string'&&/^(0|[1-9]\d{0,27})$/.test(atlv)&&BigInt(atlv)<=CAP,'Invalid amount in atlv.');
  const text=atlv.padStart(19,'0'),fraction=text.slice(-18).replace(/0+$/,'');
  return text.slice(0,-18)+(fraction?'.'+fraction:'');
}

export async function paymentRequest(address,amount){
  await validateAddress(address);
  requireValue(typeof amount==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,18})?$/.test(amount),
    'Use a positive TLV amount with at most 18 decimal places.');
  const [whole,dec='']=amount.split('.');
  const value=BigInt(whole+dec.padEnd(18,'0'));
  requireValue(value>0n&&value<=CAP,'Enter more than zero and at most 1 billion test TLV.');
  return 'talva:'+address+'?atlv='+value;
}

export async function inspectRequest(text){
  const match=typeof text==='string'&&text.length<=126&&/^talva:(tlvdev1[0-9a-f]{74})\?atlv=([1-9]\d{0,27})$/.exec(text);
  requireValue(match,'Paste an exact Talva devnet request with one positive atlv amount.');
  const address=await validateAddress(match[1]),amount=formatAmount(match[2]);
  requireValue(await paymentRequest(address,amount)===text,'Request does not match.');
  return {address,amount,atlv:match[2]};
}

export async function accountQuery(address,genesis){
  requireValue(typeof genesis==='string'&&/^[0-9a-f]{64}$/.test(genesis),'Enter the 64-character hash from your own devnet initializer.');
  return {network:NETWORK,chainId:CHAIN_ID,genesis,address:await validateAddress(address)};
}

export function balanceSnapshot(query,snapshot){
  requireValue(snapshot?.network===NETWORK&&snapshot.chainId===CHAIN_ID&&snapshot.genesis===query.genesis&&
    snapshot.address===query.address&&Number.isSafeInteger(snapshot.height)&&snapshot.height>0,
    'The account or network changed. No balance displayed.');
  return {tlv:formatAmount(snapshot.atlv),height:snapshot.height};
}
