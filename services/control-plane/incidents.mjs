// Private, bounded observations. No request payloads, audit mutations or per-client identifiers.
import {currentHost,degradationSignals,intervalsRecovered,nodeRecovered} from './degradation.mjs';

const minute=60000, hour=60*minute, maxHistory=120;
export const sampleInterval=30000;
const rules=Object.freeze({
  origin:['Origin check','Request origin refused','A POST did not meet the console origin policy.'],
  format:['Request parser','Request format refused','An unsupported or malformed request was blocked.'],
  login:['Owner sign-in','Sign-in proof refused','A login challenge or signature was missing, invalid or expired.'],
  session:['Private API','Session refused','A private request did not have a valid active session.'],
  csrf:['Private API','Request token refused','The request did not carry the required session-bound token.'],
  approval:['Offline approval','Approval refused','A signed operation could not be approved. Check the request, signature and expiry.'],
  policy:['Owner controls','Policy refusal','A private operation did not meet its authorization or input policy.'],
  limit:['Request limiter','Requests throttled','The console rate limit was reached.'],
  frozen:['Owner lock','Access locked','A request arrived during owner lockdown.']
});
const atMinute=time=>Math.floor(time/minute)*minute;
export function createIncidents(clock=Date.now){
  const groups=new Map(),open=new Map();
  let startedAt=clock(),latest=startedAt,sampledAt=null,discarded=0,history=[],gaps=0;
  function reset(now){
    groups.clear();open.clear();history=[];sampledAt=null;startedAt=now;discarded=0;gaps=0;
  }
  function advance(){
    const now=clock();
    if(now<latest)reset(now);
    latest=now;
    const oldest=atMinute(now)-59*minute;
    for(const [key,r] of groups)if(r.minute<oldest)groups.delete(key);
    history=history.filter(r=>r.endedAt>=now-hour);
    return now;
  }
  function block(code){
    if(!Object.hasOwn(rules,code))return;
    const now=advance(),bucket=atMinute(now),key=bucket+'-'+code;
    const row=groups.get(key)??{minute:bucket,code,count:0,firstAt:now};
    row.count=Math.min(row.count+1,Number.MAX_SAFE_INTEGER);
    row.lastAt=now;
    groups.set(key,row);
  }
  function close(key,now,state){
    const previous=open.get(key);
    history.unshift({...previous,state,endedAt:now});
    if(history.length>maxHistory){history.pop();discarded++}
    open.delete(key);
  }
  function observe(sample){
    const now=advance();
    const signals=degradationSignals({...sample,now});
    const current=new Set();
    if(sampledAt!==null&&now-sampledAt>sampleInterval*3){
      gaps++;
      for(const key of open.keys())close(key,now,'unknown');
    }
    sampledAt=now;
    for(const {code,source,title,detail,severity} of signals){
      const key=source+'/'+code;
      current.add(key);
      const previous=open.get(key);
      open.set(key,{code,source,title,detail,severity,state:'active',firstAt:previous?.firstAt??now,lastAt:now,
        observations:(previous?.observations??0)+1,endedAt:null});
    }
    for(const [key,prior] of open){
      if(current.has(key))continue;
      const {source}=prior;
      const site=sample.sites?.find(x=>x.site===source);
      const node=sample.nodes?.rows?.find(x=>x.label===source);
      // An omitted or unconfigured signal is never proof of recovery.
      let state='unknown';
      if(site){
        if(site.state==='responding'&&(prior.code!=='site-slow'||(Number.isSafeInteger(site.ms)&&site.ms>=0&&site.ms<600)))state='recovered';
        else if(sample.controls?.some(x=>x.site===source&&x.paused&&x.until>now)&&site.status===503)state='planned';
      }else if(node){
        if(nodeRecovered(prior.code,node,sample.nodes,now))state='recovered';
      }else if(source==='Application'||source==='Consensus'){
        const evidence=source==='Application'?sample.network:sample.analytics;
        if(!evidence&&now-prior.lastAt<=sampleInterval*3)continue;
        if(source==='Application'&&sample.network?.state==='observed')state='recovered';
        if(source==='Consensus'&&intervalsRecovered(sample.analytics,now))state='recovered';
      }else if(source==='Host'&&currentHost(sample.host,now)){
        const {cpuPercent,memoryFree,memoryTotal,diskFree,diskTotal}=sample.host;
        if(prior.code==='host-cpu'&&Number.isFinite(cpuPercent)&&cpuPercent>=0&&cpuPercent<90)state='recovered';
        if(prior.code==='host-memory'&&memoryTotal>0&&memoryFree>=memoryTotal*.05&&memoryFree<=memoryTotal)state='recovered';
        if(prior.code==='host-storage'&&diskTotal>0&&diskFree>=diskTotal*.1&&diskFree<=diskTotal)state='recovered';
      }
      else if(source==='Fleet'&&sample.nodes?.state==='observed')state='recovered';
      close(key,now,state);
    }
  }
  function snapshot(){
    const now=advance();
    const rows=[...groups.values()].map(row=>{
      const [source,title,detail]=rules[row.code];
      return {...row,source,title,detail,severity:row.code==='limit'||row.count>=3?'warning':'notice'};
    }).sort((a,b)=>b.lastAt-a.lastAt);
    const sum=items=>items.reduce((total,row)=>total+row.count,0);
    const active=[...open.values()].sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical')||b.lastAt-a.lastAt);
    return {startedAt,now,intervalMs:sampleInterval,sampledAt,gaps,
      security:{rows,total:sum(rows),recent:sum(rows.filter(row=>row.minute>=atMinute(now)-4*minute))},
      service:{active,history:[...history],discarded}};
  }
  return {block,observe,snapshot};
}

// Contact only the operator's fixed local monitors. No wallet, receipt or archived data is read here.
export function scheduleSampling(server,read,observe,{delay=sampleInterval}={}){
  let timer,closed=false;
  const run=async()=>{
    if(closed)return;
    try{
      const sample=await read();
      if(!closed)observe(sample);
    }catch{/* Missing evidence will be visible as a gap. Never fabricate a healthy reading. */}
    finally{
      if(!closed){timer=setTimeout(run,delay);timer.unref()}
    }
  };
  server.once('listening',run);
  server.once('close',()=>{closed=true;clearTimeout(timer)});
}
