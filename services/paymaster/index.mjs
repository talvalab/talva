import {createHash, createPublicKey, sign, verify} from 'node:crypto';

function requireThat(ok) { if (!ok) throw Error('sponsorship policy rejected'); }
function uint(x,bits=64) {
  requireThat(typeof x==='string' && x.length<=78 && /^(0|[1-9][0-9]*)$/.test(x) && BigInt(x)<2n**BigInt(bits));
  return BigInt(x);
}
function id(x) { requireThat(typeof x==='string' && /^[a-f0-9]{64}$/.test(x)); return x; }
function word(s) { return s.padStart(64,'0'); }
function handle(x) { return id(x).slice(-40); }
export function price({gasLimit,maxFeePerGas,numerator,denominator,spreadBps}) {
  const g=uint(gasLimit), p=uint(maxFeePerGas), n=uint(numerator,256), d=uint(denominator,256), s=uint(spreadBps);
  requireThat(g>=21000n && g<=10000000n && p && n && d && s<=10000n);
  const divisor=d*10000n;
  const charge=(g*p*n*(10000n+s)+divisor-1n)/divisor;
  requireThat(charge<2n**256n);
  return {maxNative:String(g*p),maxTokenCharge:String(charge)};
}
// The sponsor, not a request, supplies all policy, code identity and account state.
export function plan(b,policy) {
  const {genesis,token,payer,merchant,sponsor,amount,height,rate,consent,expectedCodeHash,observedCodeHash}=policy;
  requireThat(Array.isArray(b) && b.length===19 && b.every(x=>typeof x==='string') && b[18]==='');
  requireThat(id(expectedCodeHash)===id(observedCodeHash) && /^0x[0-9a-f]{40}$/.test(token));
  const head=uint(height), expiry=uint(b[11]);
  requireThat(head<expiry && expiry<=head+1000n && uint(amount,256)>0n);
  const {maxNative,maxTokenCharge}=price({...rate,gasLimit:b[15],maxFeePerGas:b[16]});
  requireThat(uint(consent,256)>=BigInt(maxTokenCharge) && uint(sponsor.balance,256)>=BigInt(maxNative));
  requireThat(payer.keyVersion===1 && sponsor.keyVersion===1 && merchant.keyVersion===1);
  requireThat(new Set([handle(payer.id),handle(merchant.id),handle(sponsor.id)]).size===3);
  uint(sponsor.nonce); uint(payer.nonce);
  const data='6700273f'+word(handle(merchant.id))+word(BigInt(amount).toString(16))+
    word(handle(sponsor.id))+word(BigInt(maxTokenCharge).toString(16));
  const expected=['talva-tx','1','talva-devnet-1','771811',id(genesis),'evm-call',payer.id,'0x'+handle(payer.id),
    'ml-dsa-65','1',payer.nonce,b[11],token,'0',data,b[15],b[16],'0',''];
  requireThat(expected.every((x,i)=>b[i]===x));
  const prefix=[sponsor.id,maxTokenCharge,b[11],sponsor.nonce,rate.numerator,rate.denominator,rate.spreadBps].join('.');
  // Fixed-width public key and signatures determine the exact signed wire size.
  // This is only the intrinsic floor; EVM execution may require more gas.
  const estimatedWire=JSON.stringify([[...expected.slice(0,18),prefix+'.'+'0'.repeat(6618)],
    '0'.repeat(3904),'0'.repeat(6618)]);
  const size=Buffer.byteLength(estimatedWire);
  requireThat(size<=128000 && uint(b[15])>BigInt(21000+4*size));
  const message=Buffer.from('TALVA/sponsor/v1\0'+JSON.stringify([...expected.slice(0,18),prefix]));
  return {prefix,message,maxNative,maxTokenCharge,data};
}
function checkKey(publicKey,policy) {
  requireThat(publicKey.asymmetricKeyType==='ml-dsa-65');
  const raw=publicKey.export({type:'spki',format:'der'}).subarray(-1952);
  requireThat(createHash('sha256').update('TALVA/account/v1\0').update(raw).digest('hex')===policy.sponsor.id);
}
export function quote(b,policy,key) {
  const {prefix,message}=plan(b,policy);
  checkKey(createPublicKey(key),policy);
  return [...b.slice(0,18),prefix+'.'+sign(null,message,key).toString('hex')];
}
export function inspect(b,policy,publicKey) {
  requireThat(Array.isArray(b) && b.length===19 && typeof b[18]==='string' && b[18].length<7100);
  checkKey(publicKey,policy);
  const p=plan([...b.slice(0,18),''],policy);
  const sig=b[18].slice(p.prefix.length+1);
  requireThat(b[18].startsWith(p.prefix+'.') && /^[a-f0-9]{6618}$/.test(sig) && verify(null,p.message,publicKey,Buffer.from(sig,'hex')));
  return p;
}
