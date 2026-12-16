// Owner Console adapter for the existing one-resource, static JSON staging agent.
// The installation paths are operator choices. No request can select either path.
import {closeSync,constants,fstatSync,fsyncSync,lstatSync,openSync,opendirSync,readSync,realpathSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {promote,releasePlan,validatePlan} from '../deploy-agent/agent.mjs';
import {canonical,Denied,fields,hex,requireThat,sha,threshold,validatePolicy} from './policy.mjs';

const limit=48*1024, maxOperations=256;
const time=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
export function validatePromotion(data){
  fields(data,'digest commit revision expires operation artifactDigest configDigest');
  const {digest,commit,revision,expires,operation,artifactDigest,configDigest}=data;
  requireThat([digest,operation,artifactDigest,configDigest].every(hex)&&
    typeof commit==='string'&&/^[a-f0-9]{40}$/.test(commit)&&
    Number.isSafeInteger(revision)&&revision>0&&time(expires)&&expires>=300000);
}

function pathCheck(path){
  requireThat(typeof process.geteuid==='function'&&!!constants.O_NOFOLLOW&&
    typeof path==='string'&&Buffer.byteLength(path)<=1024&&resolve(path)===path);
}
const stat=path=>lstatSync(path,{throwIfNoEntry:false});
function privateDir(path){
  pathCheck(path);
  const s=stat(path);
  requireThat(s?.isDirectory()&&s.uid===process.geteuid()&&(s.mode&0o7777)===0o700&&realpathSync.native(path)===path);
}
function syncDir(path){
  const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{fsyncSync(fd)}finally{closeSync(fd)}
}
function privateJSON(path,maximum=limit){
  const check=s=>requireThat(s?.isFile()&&s.uid===process.geteuid()&&(s.mode&0o7777)===0o600&&
    s.nlink===1&&s.size>0&&s.size<=maximum);
  const before=stat(path);
  check(before);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const start=fstatSync(fd);
    check(start);
    requireThat(before.dev===start.dev&&before.ino===start.ino);
    const bytes=Buffer.alloc(start.size+1);
    let n=0;
    while(n<bytes.length){
      const count=readSync(fd,bytes,n,bytes.length-n,null);
      if(!count)break;
      n+=count;
    }
    const end=fstatSync(fd);
    check(end);
    requireThat(n===start.size&&end.size===n&&end.ctimeMs===start.ctimeMs);
    const raw=bytes.subarray(0,n), value=JSON.parse(raw.toString('utf8'));
    requireThat(raw.equals(Buffer.from(canonical(value))));
    return value;
  }finally{closeSync(fd)}
}

function summary(bundle){
  const {commit,revision,expires,operation,artifactDigest,configDigest}=bundle.signed.plan;
  const data={digest:sha(canonical(bundle)),commit,revision,expires,operation,artifactDigest,configDigest};
  validatePromotion(data);
  return data;
}
function approved(policy,envelope,at){
  const {signed,artifact,config}=envelope;
  requireThat(typeof artifact==='string'&&typeof config==='string'&&time(at)&&time(signed.plan.issued));
  return validatePlan(policy,signed,Buffer.from(artifact),Buffer.from(config),at);
}

// Older authorizations retain their exact plan and signatures, without artifact bytes.
// Verify these receipts separately. Only the active and candidate bytes undergo validatePlan.
function receipt(dir,policy,operation,now){
  const signed=privateJSON(join(dir,operation+'.authorized'));
  const row=privateJSON(join(dir,operation+'.applied'),512);
  fields(signed,'plan releases owner');
  fields(row,'digest revision at');
  const {plan,releases,owner}=signed;
  const {issued,revision,commit,artifactDigest,configDigest}=plan;
  const digest=sha(canonical(signed));
  validatePromotion({digest,commit,revision,expires:plan.expires,operation,artifactDigest,configDigest});
  requireThat(row.digest===digest&&row.revision===revision&&time(row.at)&&time(issued)&&
    issued<=row.at&&row.at<plan.expires&&row.at<=now);
  const expected=releasePlan(policy,{commit,revision},'','',issued);
  requireThat(canonical(plan)===canonical({...expected,operation,artifactDigest,configDigest}));
  threshold('release',plan,releases,policy.release,3);
  threshold('deploy',plan,[owner], [policy.owner],1);
  return {operation,digest,revision,at:row.at,issued};
}
function history(root,policy,now){
  privateDir(root);
  requireThat(time(now)&&!stat(join(root,'rollout.lock')));
  const dir=join(root,'receipts'), active=join(root,'active.json');
  if(!stat(dir)){
    requireThat(!stat(active));
    return {rows:[]};
  }
  privateDir(dir);
  const entries=opendirSync(dir),operations=new Set();
  let count=0;
  try{
    for(let file;(file=entries.readSync());){
      const match=/^([a-f0-9]{64})\.(authorized|applied)$/.exec(file.name);
      requireThat(match&&file.isFile()&&++count<=2*maxOperations);
      operations.add(match[1]);
    }
  }finally{entries.closeSync()}
  requireThat(count===2*operations.size);
  if(!count){
    requireThat(!stat(active));
    return {rows:[]};
  }
  const rows=[...operations].map(op=>receipt(dir,policy,op,now)).sort((a,b)=>a.revision-b.revision);
  for(let i=1;i<rows.length;i++)requireThat(rows[i].revision>rows[i-1].revision&&rows[i].at>=rows[i-1].at);
  const current=privateJSON(active),last=rows.at(-1);
  fields(current,'signed artifact config');
  requireThat(last.digest===sha(canonical(current.signed)));
  const content=approved(policy,current,last.at);
  return {rows,current,status:{revision:last.revision,...content}};
}

export function readStagingStatus(directory,policy,now=Date.now()){
  const {status}=history(directory,validatePolicy(policy),now);
  requireThat(status);
  return status;
}

export function createStaging(directory,candidateFile,policy){
  const pin=structuredClone(validatePolicy(policy));
  let seen=[];
  function inspect(now){
    if(!directory||!candidateFile)return {state:'unavailable'};
    pathCheck(directory);
    pathCheck(candidateFile);
    const folder=dirname(candidateFile),name=basename(candidateFile);
    requireThat(!folder.startsWith(directory+'/')&&
      (folder!==directory||(!['active.json','receipts','rollout.lock'].includes(name)&&!name.startsWith('.candidate-'))));
    if(!stat(directory)||!stat(folder))return {state:'unavailable'};
    privateDir(folder);
    const {rows,current}=history(directory,pin,now);
    requireThat(seen.every((prior,i)=>rows[i]&&canonical(prior)===canonical(rows[i])));
    seen=rows;
    if(!stat(candidateFile))return {state:'unavailable'};
    const bundle=privateJSON(candidateFile);
    fields(bundle,'signed artifact config checks');
    const {checks,signed,artifact,config}=bundle;
    fields(checks,'backup capacity compatible healthy');
    requireThat(Object.values(checks).every(v=>v===true));
    const candidate=summary(bundle),last=rows.at(-1);
    if(current&&canonical(current)===canonical({signed,artifact,config}))return {state:'applied',candidate};
    requireThat(rows.length<maxOperations&&(!last||candidate.revision>last.revision)&&
      !rows.some(r=>r.operation===candidate.operation)&&!stat(join(directory,'.candidate-'+candidate.operation)));
    approved(pin,bundle,now);
    return {state:'ready',candidate,bundle};
  }
  return {
    status(now=Date.now()){
      try{
        const {state,candidate}=inspect(now);
        return candidate?{state,candidate}:{state};
      }catch{return {state:'invalid'}}
    },
    publish(data,now=Date.now()){
      try{
        validatePromotion(data);
        const {state,candidate,bundle}=inspect(now);
        requireThat(state==='ready'&&canonical(data)===canonical(candidate));
        const {signed,artifact,config,checks}=bundle;
        const result=promote(directory,pin,signed,Buffer.from(artifact),Buffer.from(config),checks,now);
        syncDir(join(directory,'receipts'));
        syncDir(directory);
        const after=history(directory,pin,now);
        requireThat(result.revision===candidate.revision&&after.status.revision===candidate.revision&&
          canonical(after.current)===canonical({signed,artifact,config}));
        seen=after.rows;
        return {revision:result.revision};
      }catch{throw new Denied('staging unavailable')}
    }
  };
}
