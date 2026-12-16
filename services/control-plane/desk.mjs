import {vestingPreview} from './vesting.mjs';
import {availableParallelism,cpus,freemem,totalmem,uptime} from 'node:os';
import {statfsSync,readFileSync,lstatSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {resolve,join} from 'node:path';
import {hex,requireThat,sha} from './policy.mjs';
import {sites,localOrigin} from '../../apps/site/sites.mjs';
import {amount,unit} from './ledger.mjs';

const readJson=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const economics=readJson('../../economics/policy/public.json').en;
const releaseGates=readJson('../../docs/launch-gates.json').map(({id,status})=>({id,status}));
const wallets=readJson('../../apps/wallet-extension/manifest.json').version;
export const releaseDesk={vesting:vestingPreview(),gates:releaseGates,extension:wallets,publicActivation:false,allocations:economics.allocations};

export function cashFlow(entries,budgets=[]){
  const periods=new Map(),byReference=new Map();
  const get=(month,asset)=>{
    const key=month+'-'+asset;
    if(!periods.has(key))periods.set(key,{month,asset,unit:unit(asset),revenue:0n,expense:0n,limit:null});
    return periods.get(key);
  };
  for(const e of entries){
    const period=get(new Date(e.time).toISOString().slice(0,7),e.asset);
    const category=e.category==='correction'?byReference.get(e.reverses):e.category;
    requireThat(['revenue','expense'].includes(category)&&amount(e.amount));
    period[category]+=(e.category==='correction'?-1n:1n)*BigInt(e.amount);
    byReference.set(e.reference,category);
  }
  for(const b of budgets)get(b.month,b.asset).limit=b.limit;
  return [...periods.values()].map(({revenue,expense,...row})=>({...row,revenue:String(revenue),expense:String(expense),
    net:String(revenue-expense),remaining:row.limit===null?null:String(BigInt(row.limit)-expense)}))
    .sort((a,b)=>b.month.localeCompare(a.month)||a.asset.localeCompare(b.asset));
}
function cpuSample(){
  let idle=0,all=0;
  for(const core of cpus()){
    idle+=core.times.idle;
    for(const v of Object.values(core.times))all+=v;
  }
  return {idle,all};
}
export function createHostMonitor(cert,dir){
  const certEnds=cert?Date.parse(new X509Certificate(cert).validTo):null;
  let last=cpuSample();
  return ()=>{
    const observed=cpuSample(),delta=observed.all-last.all;
    const load=delta>0?Math.min(100,Math.max(0,Math.round(100*(1-(observed.idle-last.idle)/delta)))):null;
    last=observed;
    let diskFree=null,diskTotal=null;
    if(dir)try{
      const fs=statfsSync(dir);
      diskFree=fs.bavail*fs.bsize;diskTotal=fs.blocks*fs.bsize;
    }catch{/* disk data is optional */}
    return {cpuPercent:load,parallelism:availableParallelism(),memoryFree:freemem(),memoryTotal:totalmem(),
      diskFree,diskTotal,uptimeSeconds:Math.floor(uptime()),processBytes:process.memoryUsage().rss,
      certEnds,node:process.versions.node,platform:process.platform,observedAt:Date.now()};
  };
}

export function siteMonitor(base){
  if(base!==undefined)requireThat(/^[1-9]\d{3,4}$/.test(String(base))&&Number(base)>=1024&&Number(base)<=65528);
  const inventory=Object.entries(sites).map(([site,{domain}])=>({site,domain}));
  return async()=>Promise.all(inventory.map(async row=>{
    if(base===undefined)return {...row,state:'not configured'};
    const start=performance.now();
    try{
      const result=await fetch(localOrigin(row.site,Number(base))+'/',{method:'HEAD',redirect:'error',
        credentials:'omit',signal:AbortSignal.timeout(900)});
      const match=result.headers.get('x-talva-site')===row.site;
      return {...row,state:!match?'unrecognized':result.status===200?'responding':result.status===503?'unavailable':'unexpected',
        ms:Math.round(performance.now()-start),status:result.status};
    }catch{return {...row,state:'unreachable'}}
  }));
}

// Only an operator-specified folder and a separately supplied report digest are accepted.
// Never forward logs, local paths, wallet IDs, proof payloads or arbitrary strings.
export function labSnapshot(folder,digest){
  if(!folder&&!digest)return {state:'not configured'};
  try{
    requireThat(hex(digest)&&folder&&lstatSync(folder).isDirectory());
    function read(file,pin){
      const path=join(resolve(folder),file),meta=lstatSync(path);
      requireThat(meta.isFile()&&meta.size<=1048576&&hex(pin));
      const bytes=readFileSync(path);requireThat(sha(bytes)===pin);
      return JSON.parse(bytes);
    }
    const r=read('report.json',digest);
    requireThat(r.productionReady===false&&r.network==='talva-devnet-1'&&hex(r.genesis)&&r.local.length===20&&
      Number.isSafeInteger(r.nodeTests)&&r.nodeTests>0&&Number.isFinite(Date.parse(r.created)));
    const input=file=>read(file+'.json',r.sha256[file+'.json']);
    const w=input('work'),a=input('automation'),f=input('finance'),b=input('bench'),e=input('earn'),u=input('usd');
    const integer=x=>{requireThat(Number.isSafeInteger(x)&&x>=0);return x};
    const units=x=>{requireThat(amount(x));return x};
    requireThat([w,e,b].every(x=>x.genesis===r.genesis)&&w.verifiedNodes===4&&a.verifiedNodes===4&&f.verifiedNodes===4&&
      w.payment.recipients.length===w.checked.length&&w.checked.length===3&&w.payment.principalTLV==='9'&&
      w.payment.recipients.reduce((out,v)=>out+BigInt(units(v.atlv)),0n)===9000000000000000000n);
    const workers=w.checked.map(item=>{
      const row=w.payment.recipients.find(x=>x.address===item.address);
      requireThat(row&&item.accepted===item.matched);
      return {shares:integer(item.accepted),atlv:units(row.atlv)};
    });
    return {state:'pinned',digest,genesis:r.genesis,created:new Date(r.created).toISOString(),nodeTests:r.nodeTests,
      workers,workFee:units(w.payment.feeAtlv),daoVotes:integer(a.dao.yes),reserved:units(a.dao.reservedTLV),
      disbursed:units(a.dao.disbursedTLV),paid:units(a.intent.paidTLV),returned:units(a.intent.returnedTLV),
      finance:integer(f.receipts),reverts:integer(f.reverts),automations:integer(a.receipts),testUnits:units(u.supply),
      earned:units(e.claimedAtlv),sequential:integer(b.sequential.verifiedTransfers),parallel:integer(b.concurrent.verifiedTransfers)};
  }catch{return {state:'invalid'}}
}
export function warnings({nodes,network,host,continuity,sites,controls,labs,now,s}){
  const rows=[];
  const add=(level,title,detail)=>rows.push({level,title,detail});
  if(network.state!=='observed'||nodes.fresh!==nodes.configured||!nodes.configured||nodes.state==='conflict')
    add('danger','Check the configured nodes','Check both genesis pins and the height reported by each node.');
  if(network.review?.matches===false)add('danger','Fee reconciliation failed','Review the receipt index and the protocol pools before using fee figures.');
  if(continuity.state==='invalid')add('danger','Backup integrity','Preserve all copies and compare the independent audit checkpoint.');
  else if(continuity.state!=='verified')add('attention','Recovery drill pending','Create a snapshot and verify a separate restore.');
  else if(now-continuity.backupAt>86400000)add('attention','Backup older than one day','Create a fresh snapshot and repeat the drill.');
  if(host.certEnds&&host.certEnds-now<2*86400000)add('attention','TLS certificate expires soon','Replace the development certificate and verify the new pin offline.');
  if(host.diskTotal&&host.diskFree/host.diskTotal<0.1)add('danger','Low storage','Less than 10% is available on the control volume.');
  const failures=sites.filter(row=>!['responding','not configured'].includes(row.state)&&
    !(row.state==='unavailable'&&row.status===503&&controls?.some(x=>x.site===row.site&&x.paused&&x.until>now)));
  if(failures.length)add('attention','Site availability',failures.length+' local site checks need review.');
  if(labs.state==='invalid')add('attention','Historical evidence withheld','Recheck the report digest and related files.');
  const rejections=s.audit.slice(-100).filter(e=>e.outcome==='rejected'&&e.time>now-300000);
  if(rejections.length>=3)add('attention','Recent denials',rejections.length+' rejected requests in the last five minutes among the last 100 events.');
  return rows;
}
