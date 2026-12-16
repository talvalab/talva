// Local development only. This module never opens TLS, private signer or key files.
// The server owns proof verification, the live store lock and the subsequent audit.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, opendirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {auditCheck, loadState} from './ledger.mjs';
import {canonical, fields, hex, publicID, requireThat, sha, validatePolicy} from './policy.mjs';

const eventLimit=256, imageLimit=8*1024*1024, totalLimit=64*1024*1024;
const validTime=t=>Number.isSafeInteger(t) && t>0 && t<=8640000000000000;
const invalid=()=>({state:'invalid',backupAt:null,drillAt:null,integrity:false,count:0});

function checkDir(path) {
  const st=lstatSync(path);
  requireThat(st.isDirectory() && (st.mode&0o7777)===0o700 && st.uid===process.geteuid()
    && realpathSync.native(path)===path);
}
function checkFile(st,maximum) {
  requireThat(st.isFile() && (st.mode&0o7777)===0o600 && st.uid===process.geteuid() &&
    st.nlink===1 && st.size<=maximum);
}
function readPrivate(path,maximum) {
  const before=lstatSync(path);
  checkFile(before,maximum);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const st=fstatSync(fd);
    checkFile(st,maximum);
    requireThat(before.dev===st.dev && before.ino===st.ino);
    const bytes=readFileSync(fd);
    requireThat(bytes.length===st.size);
    return bytes;
  } finally {closeSync(fd)}
}
function syncDir(path) {
  const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try {fsyncSync(fd)} finally {closeSync(fd)}
}
function createFile(path,data) {
  writeFileSync(path,data,{mode:0o600,flag:'wx',flush:true});
  requireThat(readPrivate(path,data.length).equals(data));
}

// Only sealed bytes touch the scratch directory. loadState checks GCM authentication,
// the complete ML-DSA policy and the audit chain. It never serves the scratch store.
function reopen(root,seal,bytes) {
  const dir=mkdtempSync(join(root,'.restore-'));
  const image=join(dir,'state.enc');
  try {
    checkDir(dir);
    createFile(image,bytes);
    const restored=loadState(dir,seal);
    try {
      const state=restored.read();
      requireThat(state.audit.length>0 && Array.isArray(state.entries) &&
        Array.isArray(state.queue) && Array.isArray(state.checkpoints));
      return state;
    } finally {restored.close()}
  } finally {
    if(lstatSync(image,{throwIfNoEntry:false}))unlinkSync(image);
    rmdirSync(dir);
    syncDir(root);
  }
}

function summary({backupAt=null,drillAt=null,count=0}) {
  return {state:drillAt?'verified':backupAt?'ready':'empty',backupAt,drillAt,
    integrity:drillAt?true:null,count};
}

// Call backup(now) or drill(now) only inside a signed step-up store.change callback.
// Immediately append the accepted audit row at that same timestamp, before commit.
// The accepted rows form the inventory. A missing or orphaned file blocks further work.
export function createContinuity(dir,seal,store) {
  requireThat(typeof process.geteuid==='function' && !!constants.O_NOFOLLOW &&
    Buffer.isBuffer(seal) && seal.length===32);
  const root=resolve(dir), archive=join(root,'backups');
  checkDir(root);
  const instance=validatePolicy(store.read().policy).instance;
  const tagFor=(event,previous,row)=>createHmac('sha256',seal)
    .update('TALVA/OWNER/DEV/CONTINUITY/1\0')
    .update(canonical({event,previous,instance,sequence:row.sequence,head:row.prev,authority:row.authority}))
    .digest('hex');

  function inspect() {
    checkDir(root);
    checkFile(lstatSync(join(root,'state.lock')),0);
    const live=store.read();
    requireThat(validatePolicy(live.policy).instance===instance);
    const head=auditCheck(live);
    const rows=live.audit.filter(r=>r.outcome==='accepted' && ['backup','drill'].includes(r.action));
    requireThat(rows.length<=eventLimit);
    const history={live,head,policy:sha(canonical(live.policy)),previous:null,latest:null,
      count:0,backupAt:null,drillAt:null,total:0,sequence:rows.length+1};
    if(!lstatSync(archive,{throwIfNoEntry:false})){
      requireThat(rows.length===0);
      return history;
    }
    checkDir(archive);
    const inventory=new Set();
    const directory=opendirSync(archive);
    try {
      for(let f;(f=directory.readSync());){
        requireThat(f.isFile() && inventory.size<eventLimit*2);
        inventory.add(f.name);
      }
    } finally {directory.closeSync()}
    for(const [index,row] of rows.entries()){
      const prefix=String(index+1).padStart(4,'0');
      requireThat(inventory.delete(prefix+'.json'));
      const raw=readPrivate(join(archive,prefix+'.json'),1024);
      const entry=JSON.parse(raw);
      fields(entry,'action at image policy tag');
      const {tag,...event}=entry;
      requireThat(canonical(entry)===raw.toString('utf8') && event.action===row.action &&
        validTime(event.at) && event.at===row.time && event.at>=(history.drillAt??history.backupAt??0) &&
        hex(row.authority) && hex(row.digest) && hex(tag) && hex(event.image) && hex(event.policy));
      requireThat(timingSafeEqual(Buffer.from(tag,'hex'),Buffer.from(tagFor(event,history.previous,row),'hex')));
      history.previous=tag;
      if(event.action==='backup'){
        requireThat(inventory.delete(prefix+'.enc'));
        const bytes=readPrivate(join(archive,prefix+'.enc'),imageLimit);
        history.total+=bytes.length;
        requireThat(history.total<=totalLimit && sha(bytes)===event.image);
        history.latest={bytes,event,row};
        history.backupAt=event.at;
        history.drillAt=null;
        history.count++;
      } else {
        requireThat(history.latest && history.latest.event.image===event.image &&
          history.latest.event.policy===event.policy);
        history.drillAt=event.at;
      }
    }
    requireThat(inventory.size===0);
    return history;
  }

  function append(action,now) {
    const h=inspect();
    requireThat(validTime(now) && now>=(h.drillAt??h.backupAt??0) && h.sequence<=eventLimit);
    const prefix=String(h.sequence).padStart(4,'0');
    const row={sequence:h.live.audit.length+1,prev:h.head,authority:publicID(h.live.policy.owner)};
    let bytes;
    if(action==='backup'){
      bytes=readPrivate(join(root,'state.enc'),imageLimit);
      requireThat(h.total+bytes.length<=totalLimit);
      requireThat(canonical(reopen(root,seal,bytes))===canonical(h.live));
      h.count++;
      h.backupAt=now;
      h.drillAt=null;
    } else {
      requireThat(h.latest && h.latest.event.policy===h.policy);
      bytes=h.latest.bytes;
      const restored=reopen(root,seal,bytes);
      requireThat(canonical(restored.policy)===canonical(h.live.policy) &&
        auditCheck(restored)===h.latest.row.prev && restored.audit.length===h.latest.row.sequence-1);
      h.drillAt=now;
    }
    const event={action,at:now,image:sha(bytes),policy:h.policy};
    const tag=tagFor(event,h.previous,row);
    if(!lstatSync(archive,{throwIfNoEntry:false})){
      mkdirSync(archive,{mode:0o700});
      syncDir(root);
    }
    checkDir(archive);
    if(action==='backup')createFile(join(archive,prefix+'.enc'),bytes);
    createFile(join(archive,prefix+'.json'),Buffer.from(canonical({...event,tag})));
    syncDir(archive);
    return summary(h);
  }

  return Object.freeze({
    status(){
      try {
        const h=inspect();
        if(h.latest && h.latest.event.policy!==h.policy)return invalid();
        return summary(h);
      } catch {return invalid()}
    },
    backup:(now=Date.now())=>append('backup',now),
    drill:(now=Date.now())=>append('drill',now)
  });
}
