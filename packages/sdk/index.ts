/** Node 24.24+ devnet SDK. ML-DSA-65 ONLY. No mainnet or legacy EOA mode. */
import {createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
export const NETWORK='talva-devnet-1', CHAIN_ID='771811';
const ID=/^[a-f0-9]{64}$/, PUB=/^[a-f0-9]{3904}$/, SIG=/^[a-f0-9]{6618}$/;
const SPKI='308207b2300b0609608648016503040312038207a100';
export type Kind='register'|'transfer'|'delegate'|'undelegate'|'claim'|'withdraw'|'evm-create'|'evm-call';
export type Operation={kind:Kind,to?:string,value?:string,data?:string,gasLimit?:string,maxFeePerGas?:string,priorityFeePerGas?:string};
export type TxParams=Operation & {genesis:string,sender:string,nonce:string,expiry:string,keyVersion?:string};
export type DevKey=Readonly<{id:string,publicKey:string}>;
export type Receipt={txId:string,kind:Kind,sender:string,status:'reverted'|'success',height:number,fee:string,gasUsed:number|string,to:string,value:string};
const devKeys=new WeakMap<DevKey, KeyObject>();
function check(x:unknown,why='invalid input'):asserts x {if(!x)throw Error(why)}
export function integer(x:unknown,bits=64):string{
  check(typeof x==='string' && x.length<=78 && /^(0|[1-9][0-9]*)$/.test(x) && BigInt(x)<(1n<<BigInt(bits)),'noncanonical or oversized integer');
  return x;
}
export function parseTLV(x:string):string{
  check(typeof x==='string' && x.length<=79 && /^(0|[1-9][0-9]*)(?:\.[0-9]{1,18})?$/.test(x),'invalid TLV amount');
  const [w,d='']=x.split('.');
  return integer((BigInt(w)*10n**18n+BigInt(d.padEnd(18,'0'))).toString(),256);
}
export function formatTLV(x:string):string{
  const a=integer(x,256).padStart(19,'0'), f=a.slice(-18).replace(/0+$/,'');
  return a.slice(0,-18)+(f?'.'+f:'');
}
function sha(data:Uint8Array|string){return createHash('sha256').update(data).digest('hex')}
function idHex(x:string){check(typeof x==='string'&&ID.test(x),'full identity required');return x}
export function handle(id:string){return '0x'+idHex(id).slice(-40)}
export function accountId(publicKey:string){
  check(typeof publicKey==='string'&&PUB.test(publicKey),'invalid raw ML-DSA-65 public key');
  return createHash('sha256').update('TALVA/account/v1\0').update(Buffer.from(publicKey,'hex')).digest('hex');
}
/** Development display addresses are not accepted on any public network. */
export function address(id:string){
  const data='tlvdev1'+idHex(id);return data+sha(data).slice(0,10);
}
export function decodeAddress(s:string){
  check(typeof s==='string'&&s.length===81 && address(s.slice(7,71))===s,'invalid devnet address');return s.slice(7,71);
}
export function paymentRequest(id:string,amount:string){
  return 'talva:'+address(id)+'?atlv='+integer(amount,256);
}
export function parseRequest(uri:string){
  check(typeof uri==='string'&&uri.length<=180);
  const m=/^talva:(tlvdev1[0-9a-f]{74})\?atlv=([0-9]+)$/.exec(uri);
  check(m,'invalid payment request');return {id:decodeAddress(m[1]),value:integer(m[2],256)};
}
function validate(b:unknown):asserts b is string[]{
  check(Array.isArray(b)&&b.length===19&&b.every(x=>typeof x==='string'),'19-string body required');
  const [domain,v,network,chain,genesis,kind,sender,evm,alg,kv,nonce,expiry,to,value,data,gas,cap,tip,sponsor]=b;
  check(domain==='talva-tx'&&v==='1'&&network===NETWORK&&chain===CHAIN_ID&&ID.test(genesis),'wrong network');
  check(evm===handle(sender)&&alg==='ml-dsa-65'&&kv==='1','invalid account or unsupported authorization');
  check(integer(expiry)!=='0');integer(nonce);integer(value,256);
  check(BigInt(integer(gas))>=21000n&&BigInt(gas)<=10000000n);
  check(BigInt(integer(cap))>=1n+BigInt(integer(tip)),'insufficient fee ceiling');
  check(data.length<=131072&&/^(?:[a-f0-9]{2})*$/.test(data),'invalid calldata');
  if(sponsor){
    const parts=sponsor.split('.');
    const [owner,maxTokenCharge,until,quoteNonce,numerator,denominator,spreadBps,sig]=parts;
    check(parts.length===8&&kind==='evm-call'&&value==='0'&&ID.test(owner)&&owner!==sender&&until===expiry&&SIG.test(sig));
    validateTerms({maxTokenCharge,quoteNonce,numerator,denominator,spreadBps},gas,cap);
    check(data.length===264 && data.startsWith('6700273f'+'0'.repeat(24)) &&
      data.slice(136,200)===owner.slice(-40).padStart(64,'0') &&
      data.slice(200)===BigInt(maxTokenCharge).toString(16).padStart(64,'0'),'invalid sponsoredTransfer calldata');
  }
  const size=10530+JSON.stringify(b).length;
  check(size<=128000&&BigInt(gas)>=BigInt(21000+4*size),'envelope size or minimum gas');
  switch(kind){
    case 'register':check(nonce==='0'&&!to&&value==='0'&&!data);break;
    case 'transfer':case 'delegate':case 'undelegate':check(ID.test(to)&&value!=='0'&&!data);break;
    case 'claim':case 'withdraw':check(!to&&value==='0'&&!data);break;
    case 'evm-create':check(!to&&!!data);break;
    case 'evm-call':check(/^0x[a-f0-9]{40}$/.test(to));break;
    default:throw Error('unknown operation');
  }
}
const opFields=['kind','to','value','data','gasLimit','maxFeePerGas','priorityFeePerGas'];
function fields(obj:object,allowed:string[]){
  check(obj!=null&&Object.keys(obj).every(k=>allowed.includes(k)&&typeof (obj as any)[k]==='string'),'unknown or non-string field');
}
export function payload(p:TxParams){
  fields(p,[...opFields,'genesis','sender','nonce','expiry','keyVersion']);
  const b=['talva-tx','1',NETWORK,CHAIN_ID,p.genesis,p.kind,p.sender,handle(p.sender),'ml-dsa-65',p.keyVersion??'1',
    p.nonce,p.expiry,p.to??'',p.value??'0',p.data??'',p.gasLimit??(p.kind.startsWith('evm-')?'5000000':'100000'),p.maxFeePerGas??'1',p.priorityFeePerGas??'0',''];
  validate(b);return JSON.stringify(b);
}
export function decode(body:string):string[]{
  check(typeof body==='string'&&body.length<=142000,'body exceeds bound');
  const b=JSON.parse(body);
  validate(b);check(body===JSON.stringify(b),'noncanonical wire');return b;
}
export function envelope(body:string,publicKey:string,signature:string){
  const b=decode(body);check(b[6]===accountId(publicKey),'signer mismatch');
  check(typeof signature==='string'&&SIG.test(signature),'invalid signature length');
  const k=createPublicKey({key:Buffer.from(SPKI+publicKey,'hex'),type:'spki',format:'der'});
  check(k.asymmetricKeyType==='ml-dsa-65'&&verify(null,Buffer.from(body),k,Buffer.from(signature,'hex')),'signature rejected');
  return JSON.stringify([b,publicKey,signature]);
}
export function verifyEnvelope(wire:string){
  check(typeof wire==='string'&&wire.length<=154000);
  const v=JSON.parse(wire);check(Array.isArray(v)&&v.length===3);
  check(envelope(JSON.stringify(v[0]),v[1],v[2])===wire,'invalid wire');return v[0] as string[];
}
export function txId(wire:string){verifyEnvelope(wire);return sha(wire)}
/** In-memory test fixture only. No import/export or persistent secret interface. */
export function devKey():DevKey{
  const pair=generateKeyPairSync('ml-dsa-65');
  const der=pair.publicKey.export({format:'der',type:'spki'}).toString('hex');
  check(der.startsWith(SPKI));const publicKey=der.slice(SPKI.length);
  const k=Object.freeze({id:accountId(publicKey),publicKey});devKeys.set(k,pair.privateKey);return k;
}
export function signDev(k:DevKey,body:string){
  const key=devKeys.get(k);check(key,'throwaway key required');
  check(decode(body)[6]===k.id);
  return envelope(body,k.publicKey,sign(null,Buffer.from(body),key).toString('hex'));
}
class HttpFailure extends Error {status:number;constructor(status:number){super('RPC HTTP '+status);this.status=status}}
export class Devnet {
  readonly base:string;readonly genesis:string;
  private constructor(base:string,genesis:string){this.base=base;this.genesis=genesis}
  static async connect(base='http://127.0.0.1:18545',pin?:string){
    const port=/^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(base);
    check(port&&+port[1]<=65535,'explicit loopback RPC required');
    const s=await new Devnet(base,pin??'').status();return new Devnet(base,s.genesis);
  }
  async #request(path:string,body?:string){
    check(/^\/v1\/[a-z0-9/-]{1,180}$/.test(path));
    const res=await fetch(this.base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json'},body});
    if(!res.ok){await res.body?.cancel();throw new HttpFailure(res.status)}
    check(res.body);const rdr=res.body.getReader(),pieces:Uint8Array[]=[];let size=0;
    while(true){const {value,done}=await rdr.read();if(done)break; size+=value.length;
      if(size>2**20){await rdr.cancel();throw Error('oversized RPC response')}pieces.push(value)}
    return JSON.parse(Buffer.concat(pieces).toString('utf8'));
  }
  async get(path:string){return this.#request(path)}
  async status(){
    const s=await this.get('/v1/status');
    check(s.network===NETWORK&&String(s.chainId)===CHAIN_ID&&idHex(s.genesis)&&(!this.genesis||s.genesis===this.genesis),'wrong genesis or network');
    check(Number.isSafeInteger(s.height)&&s.height>=0&&s.height<Number.MAX_SAFE_INTEGER-1000);return s;
  }
  async account(id:string){
    const a=await this.get('/v1/accounts/'+idHex(id));check(a.id===id&&a.handle===handle(id)&&String(a.keyVersion)==='1');
    check(accountId(a.publicKey)===id,'incorrect account key');integer(a.nonce);integer(a.balance,256);return a;
  }
  async prepare(id:string,operation:Operation){
    fields(operation,opFields);idHex(id);
    const status=await this.status();
    const nonce=operation.kind==='register'?'0':(await this.account(id)).nonce;
    if(operation.kind==='transfer')await this.account(operation.to??'');
    return payload({...operation,genesis:this.genesis,sender:id,nonce,expiry:String(status.height+100)});
  }
  async submit(wire:string):Promise<Receipt>{
    const id=txId(wire),b=verifyEnvelope(wire),s=await this.status();
    check(b[4]===this.genesis&&BigInt(b[11])>BigInt(s.height)&&BigInt(b[11])<=BigInt(s.height+1000),'expired or different session');
    const ack=await this.#request('/v1/tx',wire);
    check(ack.txId===id,'RPC acknowledgement mismatch');
    return this.wait(id,b);
  }
  async wait(id:string,b?:string[]):Promise<Receipt>{
    const until=Date.now()+45000;
    while(Date.now()<until){
      try{
        const r=await this.get('/v1/receipts/'+idHex(id));
        check(r.txId===id&&Number.isSafeInteger(r.height)&&r.height>0&&['success','reverted'].includes(r.status),'unconfirmed receipt');
        if(b)check(r.kind===b[5]&&r.sender===b[6],'receipt identity mismatch');
        await this.status();return r;
      }catch(e){if(!(e instanceof HttpFailure)||e.status!==404)throw e}
      await sleep(250);
    }
    throw Error('pending; look up receipt before retrying: '+id);
  }
  async sendSponsoredDev(k:DevKey,op:Operation,sponsor:DevKey,t:SponsorTerms){
    return this.submit(sponsorDev(k,await this.prepare(k.id,op),sponsor,t));
  }
  async sendDev(k:DevKey,op:Operation){return this.submit(signDev(k,await this.prepare(k.id,op)))}
}

export type SponsorTerms={maxTokenCharge:string,quoteNonce:string,numerator:string,denominator:string,spreadBps:string};
function validateTerms(terms:SponsorTerms,gas:string,cap:string){
  fields(terms,['maxTokenCharge','quoteNonce','numerator','denominator','spreadBps']);
  const charged=BigInt(integer(terms.maxTokenCharge,256)),rate=BigInt(integer(terms.numerator,256));
  const divisor=BigInt(integer(terms.denominator,256))*10000n,bps=BigInt(integer(terms.spreadBps));
  integer(terms.quoteNonce);
  check(rate>0n&&divisor>0n&&bps<=10000n&&
    (BigInt(gas)*BigInt(cap)*rate*(10000n+bps)+divisor-1n)/divisor===charged,'invalid sponsored fee');
}
function sponsorMsg(b:string[],prefix:string){
  return Buffer.from('TALVA/sponsor/v1\0'+JSON.stringify([...b.slice(0,18),prefix]));
}
export function sponsorDev(k:DevKey,body:string,sponsor:DevKey,t:SponsorTerms){
  const key=devKeys.get(sponsor);check(key&&k.id!==sponsor.id);
  const b=decode(body);check(!b[18]&&b[6]===k.id&&b[5]==='evm-call'&&b[13]==='0');
  validateTerms(t,b[15],b[16]);
  const p=[sponsor.id,t.maxTokenCharge,b[11],t.quoteNonce,t.numerator,t.denominator,t.spreadBps].join('.');
  b[18]=p+'.'+'0'.repeat(6618);
  validate(b);
  b[18]=p+'.'+sign(null,sponsorMsg(b,p),key).toString('hex');
  const wire=signDev(k,JSON.stringify(b));verifySponsor(wire,sponsor.publicKey);return wire;
}
export function verifySponsor(wire:string,publicKey:string){
  const b=verifyEnvelope(wire),parts=b[18].split('.'),sig=parts.pop();
  check(sig&&accountId(publicKey)===parts[0]);
  const k=createPublicKey({key:Buffer.from(SPKI+publicKey,'hex'),type:'spki',format:'der'});
  check(verify(null,sponsorMsg(b,parts.join('.')),k,Buffer.from(sig,'hex')),'bad sponsor signature');
}
