// Company-operated split listeners only. This module has no validator, RPC or funds API.
import {appendFileSync,closeSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {binding,canonical,fields,hex,id,publicID,requireThat,sha,threshold,validatePolicy} from './policy.mjs';

export const siteNames=Object.freeze(['network','scan','wallet','market','docs','pay','studio','pass']);
const maxRevision=4096, rowBytes=65, maxTime=Number.MAX_SAFE_INTEGER-3600000;
const timestamp=n=>Number.isSafeInteger(n)&&n>=0&&n<=maxTime;

export function validateMaintenance(data){
  fields(data,'site mode expectedRevision durationSeconds');
  const {site,mode,expectedRevision,durationSeconds}=data;
  requireThat(siteNames.includes(site)&&Number.isInteger(expectedRevision)&&expectedRevision>=0&&expectedRevision<maxRevision);
  requireThat(mode==='resume'?durationSeconds===0:
    mode==='pause'&&Number.isInteger(durationSeconds)&&durationSeconds>=60&&durationSeconds<=3600);
}

function trust(policy){
  validatePolicy(policy);
  return {...binding(policy),owner:policy.owner};
}
function loadTrust(file){
  const pin=json(file);
  fields(pin,'instance environment chainId origin epoch service algorithm version owner');
  requireThat(canonical(pin)===canonical({...binding(pin),owner:pin.owner})&&hex(pin.instance)
    &&pin.environment==='development'&&typeof pin.chainId==='string'&&/^talva-dev[a-z0-9-]{0,40}$/.test(pin.chainId)
    &&typeof pin.origin==='string'&&/^https:\/\/127\.0\.0\.1:[0-9]{4,5}$/.test(pin.origin)
    &&new URL(pin.origin).origin===pin.origin&&Number(new URL(pin.origin).port)>1023
    &&Number.isSafeInteger(pin.epoch)&&pin.epoch>=1);
  publicID(pin.owner);
  return pin;
}

const write=(file,data)=>writeFileSync(file,data,{mode:0o600,flag:'wx',flush:true});
export function writeSiteTrust(file,policy){
  write(file,canonical(trust(policy)));
}
function read(file,limit){
  const stat=lstatSync(file);
  requireThat(stat.isFile()&&stat.size>0&&stat.size<=limit);
  const bytes=readFileSync(file);
  requireThat(bytes.length===stat.size);
  return bytes.toString('utf8');
}
function json(file){
  const raw=read(file,8192),value=JSON.parse(raw);
  requireThat(canonical(value)===raw);
  return value;
}
function syncDirectory(directory){
  if(process.platform==='win32')return;
  const fd=openSync(directory,'r');
  try{fsyncSync(fd)}finally{closeSync(fd)}
}
function checkDirectory(directory){
  const st=lstatSync(directory);
  requireThat(st.isDirectory()&&(process.platform==='win32'||!(st.mode&0o022)),'invalid site operations directory');
}
const first=(pin,site)=>sha(canonical({pin,site}))+'\n';
const headPath=(directory,site)=>join(directory,site+'.json');
const journalPath=(directory,site)=>join(directory,site+'.revisions');
const digest=command=>sha(canonical(command))+'\n';

function verify(pin,command,now,fresh){
  fields(command,'challenge proof');
  const {challenge:c,proof}=command;
  const {nonce,issued,expires,data,...meta}=c;
  const expected={...binding(pin),kid:publicID(pin.owner),action:'maintenance',sessionTag:null};
  requireThat(hex(nonce)&&timestamp(issued)&&timestamp(now)&&issued<=now&&expires===issued+60000
    &&(!fresh||now<expires)&&canonical(meta)===canonical(expected));
  validateMaintenance(data);
  threshold('owner',c,[proof],[pin.owner],1);
}
function describe(site,revision,command,now){
  const c=command?.challenge;
  const until=c?.data.mode==='pause'?c.issued+c.data.durationSeconds*1000:null;
  const paused=until!==null&&now<until;
  return {site,revision,paused,until:paused?until:null};
}

// The signed current command is checked against an independently persisted sequence.
// Remember the prior prefix to detect a live rollback even if both files are replaced.
function monitor(directory,pin,site){
  requireThat(siteNames.includes(site));
  const initial=first(pin,site);
  let seen=initial;
  return now=>{
    requireThat(timestamp(now));
    checkDirectory(directory);
    const rows=read(journalPath(directory,site),rowBytes*(maxRevision+1));
    const revision=rows.length/rowBytes-1;
    const snapshot=json(headPath(directory,site));
    fields(snapshot,'root command');
    const {command,root}=snapshot;
    requireThat(Number.isInteger(revision)&&rows.startsWith(seen)&&root===sha(rows));
    if(revision===0)requireThat(command===null);
    else{
      requireThat(rows.endsWith(digest(command)));
      verify(pin,command,now,false);
      const data=command.challenge.data;
      requireThat(data.site===site&&data.expectedRevision===revision-1);
    }
    seen=rows;
    return {state:describe(site,revision,command,now),rows,issued:command?.challenge.issued??0};
  };
}

export function siteOperations(directory,policy,{create=false}={}){
  const pin=trust(policy);
  if(create){
    mkdirSync(directory,{mode:0o700});
    for(const site of siteNames){
      const rows=first(pin,site);
      write(journalPath(directory,site),rows);
      write(headPath(directory,site),canonical({command:null,root:sha(rows)}));
    }
    syncDirectory(directory);
  }
  checkDirectory(directory);
  const monitors=new Map(siteNames.map(site=>[site,monitor(directory,pin,site)]));
  function validate(data,now=Date.now()){
    validateMaintenance(data);
    const current=monitors.get(data.site)(now);
    requireThat(current.state.revision===data.expectedRevision,'stale site revision');
    requireThat(current.state.paused===(data.mode==='resume'),'invalid site transition');
    return current;
  }
  function publish(command,now=Date.now()){
    verify(pin,command,now,true);
    const {data,issued}=command.challenge, {site,expectedRevision}=data;
    const lock=join(directory,site+'.lock');
    checkDirectory(directory);
    const fd=openSync(lock,'wx',0o600);
    try{
      const previous=validate(data,now);
      requireThat(issued>=previous.issued);
      const row=digest(command);
      const tmp=join(directory,'.pending-'+id());
      write(tmp,canonical({root:sha(previous.rows+row),command}));
      // A torn publication fails closed. Never infer a missing or truncated head.
      appendFileSync(journalPath(directory,site),row,{flush:true});
      renameSync(tmp,headPath(directory,site));
      syncDirectory(directory);
      return describe(site,expectedRevision+1,command,now);
    }finally{closeSync(fd);unlinkSync(lock)}
  }
  return {
    status:(now=Date.now())=>siteNames.map(site=>monitors.get(site)(now).state),
    validate:(data,now)=>{validate(data,now)},
    publish
  };
}

// Public listeners only read a dedicated public pin and one site's signed state.
// Pin at startup. Updating an owner or epoch requires restarting all scoped listeners.
export function siteGuard(directory,trustPath,site){
  const pin=loadTrust(trustPath);
  const readSite=monitor(directory,pin,site);
  return (now=Date.now())=>readSite(now).state.paused;
}
