import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import {closeSync, openSync, fsyncSync, writeFileSync, readFileSync, renameSync, existsSync, lstatSync, unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {binding, canonical, fields, hex, id, publicID, requireThat, sha, threshold, validatePolicy} from './policy.mjs';

export const amount=x=>typeof x==='string' && /^(0|[1-9][0-9]{0,47})$/.test(x);
export const asset=x=>['GEL','USD','EUR','TLV'].includes(x);
export const unit=asset=>asset==='TLV'?'atlv':asset==='GEL'?'tetri':'cent';
const ref=x=>typeof x==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,39}$/.test(x);
export const frozen=state=>state.freeze?.epoch===state.policy.epoch;
export function validateAction(action,data,state) {
  // An offline signer can check syntax without importing a copy of the private ledger.
  if(state?.policy)requireThat(!frozen(state),'owner recovery required');
  if(action==='observe'||action==='unwatch'){
    fields(data,'id scope');
    requireThat(hex(data.id)&&!/^0+$/.test(data.id)&&['company','founder','external'].includes(data.scope));
    if(!state)return;
    const rows=state.accounts??[],prior=rows.find(row=>row.id===data.id);
    requireThat(action==='observe'?!prior&&rows.length<12:prior?.scope===data.scope);
  }else if(action==='review'){
    fields(data,'operation digest');
    requireThat(hex(data.operation)&&hex(data.digest));
    if(state)requireThat(state.queue.some(x=>x.operation===data.operation)&&!(state.reviews??[]).some(x=>x.operation===data.operation));
  }else if(action==='budget'){
    fields(data,'asset limit month');
    requireThat(asset(data.asset)&&amount(data.limit)&&data.limit!=='0'&&typeof data.month==='string'&&/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(data.month));
    if(state)requireThat(!(state.budgets??[]).some(x=>x.month===data.month&&x.asset===data.asset));
  }else if (action==='entry') {
    fields(data,'asset amount category reference reverses');
    requireThat(asset(data.asset) && amount(data.amount) && data.amount!=='0' && ref(data.reference));
    if(state)requireThat(!state.entries.some(e=>e.reference===data.reference),'duplicate reference');
    requireThat(['revenue','expense','correction'].includes(data.category));
    if (data.category==='correction') {
      requireThat(ref(data.reverses)&&data.reference!==data.reverses);
      if(!state)return;
      const previous=state.entries.find(e=>e.reference===data.reverses);
      requireThat(previous && previous.category!=='correction' && previous.amount===data.amount && previous.asset===data.asset
        && !state.entries.some(e=>e.reverses===previous.reference),'invalid correction');
    } else requireThat(data.reverses===null);
  } else if (action==='prepare') {
    fields(data,'asset amount treasury destination');
    requireThat(data.asset==='TLV' && amount(data.amount) && data.amount!=='0' && ['company','community'].includes(data.treasury));
    requireThat(hex(data.destination) && !/^0+$/.test(data.destination));
  } else requireThat(['logout-all','export','checkpoint','backup','drill','lockdown'].includes(action) && data===null);
}
export function propose(p, challenge, now) {
  const d=challenge.data;
  const community=d.treasury==='community';
  return {...binding(p),action:'review-only-transfer',operation:challenge.nonce,created:now,
    notBefore:now+(community?7*86400000:86400000),expires:now+14*86400000,
    threshold:community?5:3,signers:p[d.treasury].map(publicID).sort(), denomination:'atlv',...d};
}
export function reviewTransfer(p,proposal,proofs,now=Date.now()) {
  const {created,operation,asset,amount,treasury,destination}=proposal;
  const data={asset,amount,treasury,destination};
  validateAction('prepare',data,{});
  requireThat(hex(operation) && Number.isSafeInteger(created) && canonical(proposal)===canonical(propose(p,{nonce:operation,data},created)));
  requireThat(now>=proposal.notBefore && now<proposal.expires,'outside review window');
  return threshold(treasury,proposal,proofs,p[treasury],proposal.threshold);
}
export function verifyReview(state,data,proofs,now){
  validateAction('review',data,state);
  const proposal=state.queue.find(x=>x.operation===data.operation);
  requireThat(Array.isArray(proofs)&&proofs.length===proposal.threshold&&sha(canonical(proofs))===data.digest);
  const signers=reviewTransfer(state.policy,proposal,proofs,now);
  return {operation:data.operation,signers,verifiedAt:now,proofs};
}
export function totals(entries) {
  const out={};
  for (const e of entries) {
    const category=e.category==='correction'?entries.find(x=>x.reference===e.reverses)?.category:e.category;
    const direction=(e.category==='correction'?-1n:1n)*(category==='revenue'?1n:-1n);
    out[e.asset]=(BigInt(out[e.asset]??0)+direction*BigInt(e.amount)).toString();
  }
  return Object.entries(out).map(([asset,net])=>({asset,net,denomination:unit(asset),source:'private ledger; no market conversion'}));
}
export function audit(s,action,outcome,now=Date.now(),digest=null,authority=null) {
  const prev=s.audit.at(-1)?.hash??'0'.repeat(64);
  const body={sequence:s.audit.length+1,time:now,action,outcome,digest,authority,prev};
  s.audit.push({...body,hash:sha(canonical(body))});
}
export function auditCheck(state) {
  let prev='0'.repeat(64), seq=0;
  for (const {hash,...body} of state.audit) {
    requireThat(body.prev===prev && body.sequence===++seq && hash===sha(canonical(body)),'audit mismatch');
    prev=hash;
  }
  return prev;
}
// For confidential local DEVELOPMENT storage. A host compromise can read the sealing key.
export function loadState(dir,key,initial=null) {
  const file=join(dir,'state.enc');
  requireThat(Buffer.isBuffer(key) && key.length===32);
  const stat=lstatSync(dir); requireThat(stat.isDirectory() && !(stat.mode&0o077),'private state directory required');
  const lock=join(dir,'state.lock');
  const handle=openSync(lock,'wx',0o600);
  const unlock=()=>{closeSync(handle);unlinkSync(lock)};
  function seal(state) {
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from('TALVA/OWNER/DEV/1'));
    const data=Buffer.concat([iv,cipher.update(JSON.stringify(state)),cipher.final(),cipher.getAuthTag()]);
    const tmp=join(dir,'.state-'+id());
    const fd=openSync(tmp,'wx',0o600);
    try {writeFileSync(fd,data);fsyncSync(fd)} finally {closeSync(fd)}
    renameSync(tmp,file);
    if (process.platform!=='win32') {
      const d=openSync(dir,'r'); try{fsyncSync(d)}finally{closeSync(d)}
    }
  }
  try {
    let current;
    if (initial) {
      requireThat(!existsSync(file),'already initialized');
      current={policy:validatePolicy(initial),entries:[],queue:[],audit:[],checkpoints:[]};
      audit(current,'bootstrap','created',Date.now(),sha(canonical(initial)),publicID(initial.owner));
      seal(current);
    } else {
      const meta=lstatSync(file);
      requireThat(meta.isFile()&&!(meta.mode&0o077)&&meta.nlink===1,'private state file required');
      const b=readFileSync(file);
      const decipher=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
      decipher.setAAD(Buffer.from('TALVA/OWNER/DEV/1'));
      decipher.setAuthTag(b.subarray(-16));
      current=JSON.parse(Buffer.concat([decipher.update(b.subarray(12,-16)),decipher.final()]).toString('utf8'));
      validatePolicy(current.policy); auditCheck(current);
    }
    let closed=false;
    return {read:()=>{requireThat(!closed);return structuredClone(current)},close:()=>{if(!closed){closed=true;unlock()}},
      change(fn) {
        requireThat(!closed);
        const draft=structuredClone(current);
        const result=fn(draft);
        requireThat(!(result instanceof Promise));
        validatePolicy(draft.policy); auditCheck(draft); seal(draft); current=draft;
        return result;
      }};
  } catch(e) {unlock();throw e}
}
