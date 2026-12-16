// Canonical private-control messages, deliberately distinct from all on-chain domains.
import {createHash, createPublicKey, randomBytes, sign, verify} from 'node:crypto';
export class Denied extends Error {}
export function requireThat(condition, message='denied') { if (!condition) throw new Denied(message); }
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const id = () => randomBytes(32).toString('hex');
export const hex = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
export const object = v => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
export function fields(v, expected) {
  requireThat(object(v) && Object.keys(v).sort().join(' ') === expected.split(' ').sort().join(' ')
    && Object.keys(v).length===expected.split(' ').length && Object.keys(v).every(k=>/^[a-zA-Z][a-zA-Z0-9]*$/.test(k)), 'bad fields');
}
export function canonical(v, depth=0) {
  requireThat(depth<12,'depth');
  if (v === null || typeof v === 'boolean' || typeof v === 'string' || Number.isSafeInteger(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '['+v.map(k=>canonical(k,depth+1)).join(',')+']';
  requireThat(object(v),'non-canonical');
  return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k],depth+1)).join(',')+'}';
}
export function publicID(encoded) {
  requireThat(typeof encoded==='string' && /^[A-Za-z0-9_-]{2632}$/.test(encoded),'invalid ML-DSA-65 SPKI');
  const raw=Buffer.from(encoded,'base64url');
  const k=createPublicKey({key:raw,format:'der',type:'spki'});
  requireThat(k.asymmetricKeyType==='ml-dsa-65' && k.export({type:'spki',format:'der'}).equals(raw),'wrong algorithm');
  return sha(raw);
}
export function toPublic(key) {
  const pub=key.type==='public'?key:createPublicKey(key);
  const encoded=pub.export({type:'spki',format:'der'}).toString('base64url');
  publicID(encoded);
  return encoded;
}
function msg(domain, payload) {
  requireThat(['owner','recovery','company','community','release','deploy','checkpoint'].includes(domain));
  const body=canonical(payload); requireThat(Buffer.byteLength(body)<=32768,'payload too large');
  return Buffer.from('TALVA/CONTROL/1/ML-DSA-65/'+domain+'\0'+body);
}
export function approve(key,domain,payload) {
  requireThat(key.asymmetricKeyType==='ml-dsa-65','invalid private key');
  return {kid:publicID(toPublic(key)),signature:sign(null,msg(domain,payload),key).toString('base64url')};
}
export function threshold(domain, payload, signatures, keys, minimum) {
  requireThat(Array.isArray(keys) && keys.length<=9 && Number.isInteger(minimum) && minimum>=1);
  requireThat(Array.isArray(signatures) && signatures.length>=minimum && signatures.length<=keys.length,'threshold');
  const trust=new Map(keys.map(key=>[publicID(key),key]));
  requireThat(trust.size===keys.length,'duplicate key');
  const seen=new Set(), message=msg(domain,payload);
  for (const item of signatures) {
    fields(item,'kid signature');
    const {kid,signature}=item;
    requireThat(trust.has(kid) && !seen.has(kid) && typeof signature==='string' && /^[A-Za-z0-9_-]{4412}$/.test(signature),'invalid signer');
    const key=createPublicKey({key:Buffer.from(trust.get(kid),'base64url'),format:'der',type:'spki'});
    requireThat(verify(null,message,key,Buffer.from(signature,'base64url')),'invalid approval');
    seen.add(kid);
  }
  return [...seen].sort();
}
export function validatePolicy(p) {
  fields(p,'instance environment chainId origin owner epoch recovery company community release');
  requireThat(hex(p.instance) && p.environment==='development' && typeof p.chainId==='string'
    && /^talva-dev[a-z0-9-]{0,40}$/.test(p.chainId) && p.epoch>=1 && Number.isSafeInteger(p.epoch));
  requireThat(typeof p.origin==='string' && /^https:\/\/127\.0\.0\.1:[0-9]{4,5}$/.test(p.origin)
    && new URL(p.origin).origin===p.origin && Number(new URL(p.origin).port)>1023);
  for (const [field,count] of Object.entries({recovery:3,company:5,community:9,release:5}))
    requireThat(Array.isArray(p[field]) && p[field].length===count,'signer count');
  const ids=[p.owner,...p.recovery,...p.company,...p.community,...p.release].map(publicID);
  requireThat(new Set(ids).size===ids.length,'separate key roles required');
  return p;
}
export function newPolicy(publicKeys, chainId='talva-devnet-1',origin='https://127.0.0.1:19443') {
  return validatePolicy({instance:id(),environment:'development',chainId,origin,epoch:1,...publicKeys});
}
export function binding(p) {
  return {instance:p.instance,chainId:p.chainId,environment:p.environment,origin:p.origin,epoch:p.epoch,
    service:'talva-owner-console',algorithm:'ML-DSA-65',version:1};
}
export function recoveryIntent(policy,replacement,now=Date.now()) {
  validatePolicy({...policy,owner:replacement});
  requireThat(replacement!==policy.owner);
  return {...binding(policy),action:'rotate-owner',nonce:id(),replacement,issued:now,expires:now+300000};
}
export function rotateOwner(policy,intent,proofs,now=Date.now()) {
  const {nonce,replacement,issued,expires,...rest}=intent;
  requireThat(hex(nonce) && Number.isSafeInteger(issued) && issued<=now && expires===issued+300000 && now<expires);
  requireThat(canonical(rest)===canonical({...binding(policy),action:'rotate-owner'}) && replacement!==policy.owner);
  threshold('recovery',intent,proofs,policy.recovery,2);
  return validatePolicy({...policy,epoch:policy.epoch+1,owner:replacement});
}
