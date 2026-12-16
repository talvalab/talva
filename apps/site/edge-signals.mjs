// Local observation only. The web gateway supplies one fixed category per blocked response.
// A private backend reads these files. No raw requests, strings from users or per-event logs.
import {closeSync,constants,fstatSync,lstatSync,openSync,opendirSync,readSync,realpathSync,
  renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {sites} from './sites.mjs'

const names=Object.keys(sites)
const categories=['host','origin','method','size','rate']
const blank=()=>({host:0,origin:0,method:0,size:0,rate:0})
const width=10_000,windowMs=300_000,staleMs=90_000,maximum=1_000_000
const floor=now=>Math.floor(now/width)*width
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000
const check=ok=>{if(!ok)throw Error('Invalid local site signals')}
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  keys.length===Object.keys(obj).length&&keys.every(k=>Object.hasOwn(obj,k))
const pathFor=(dir,site)=>join(dir,site+'.signals.json')
const tempFor=(dir,site)=>join(dir,'.'+site+'.signals.next')
const allowed=new Set(names.flatMap(site=>[site+'.signals.json','.'+site+'.signals.next']))
const stat=path=>lstatSync(path,{throwIfNoEntry:false})

function directory(dir){
  check(typeof process.geteuid==='function'&&constants.O_NOFOLLOW&&typeof dir==='string'&&
    dir.length<=1024&&dir===resolve(dir))
  const s=stat(dir)
  if(!s)return null
  check(s.isDirectory()&&s.uid===process.geteuid()&&(s.mode&0o7777)===0o700&&realpathSync.native(dir)===dir)
  // Do not share this folder with a console journal, credentials or user data.
  const entries=opendirSync(dir)
  try{
    let count=0
    for(let item;(item=entries.readSync());)check(++count<=allowed.size&&allowed.has(item.name))
  }finally{entries.closeSync()}
  return s
}
function regular(s){
  check(s.isFile()&&s.uid===process.geteuid()&&(s.mode&0o7777)===0o600&&s.nlink===1&&s.size>0&&s.size<=4096)
}
function load(dir,site,now){
  const path=pathFor(dir,site),s=stat(path)
  if(!s)return null
  regular(s)
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try{
    const opened=fstatSync(fd)
    regular(opened)
    const bytes=Buffer.alloc(opened.size+1)
    let length=0
    while(length<bytes.length){
      const n=readSync(fd,bytes,length,bytes.length-length,null)
      if(!n)break
      length+=n
    }
    check(length===opened.size)
    const raw=bytes.subarray(0,length),value=JSON.parse(raw.toString('utf8'))
    check(exact(value,['version','site','observedAt','buckets'])&&value.version===1&&value.site===site&&
      time(value.observedAt)&&value.observedAt%width===0&&value.observedAt<=now&&
      Array.isArray(value.buckets)&&value.buckets.length<=windowMs/width&&raw.equals(Buffer.from(JSON.stringify(value))))
    let previous=value.observedAt-windowMs
    for(const row of value.buckets){
      check(exact(row,['start',...categories])&&time(row.start)&&row.start%width===0&&
        row.start>previous&&row.start<=value.observedAt&&categories.every(key=>
          Number.isInteger(row[key])&&row[key]>=0&&row[key]<=maximum))
      previous=row.start
    }
    return value
  }finally{closeSync(fd)}
}
function save(dir,site,observedAt,buckets){
  const dest=pathFor(dir,site),temp=tempFor(dir,site),s=stat(dest)
  if(s)regular(s)
  const fd=openSync(temp,'wx',0o600)
  try{
    try{writeFileSync(fd,JSON.stringify({version:1,site,observedAt,buckets}))}finally{closeSync(fd)}
    renameSync(temp,dest)
  }catch(e){
    try{unlinkSync(temp)}catch{}
    throw e
  }
}

// One process per site and directory. Never perform disk writes in a request handler.
export function createSiteSignals(dir,site,clock=Date.now){
  check(names.includes(site))
  const root=directory(dir),now=clock()
  check(root&&time(now)&&!stat(tempFor(dir,site)))
  const prior=load(dir,site,now)
  let buckets=prior?.buckets??[],last=prior?.observedAt??0,dirty=false,timer
  function prune(start){
    while(buckets.length&&buckets[0].start<=start-windowMs)buckets.shift()
  }
  function count(category){
    if(!categories.includes(category))return
    const t=clock()
    if(!time(t))return
    const start=floor(t)
    if(start<last||start<buckets.at(-1)?.start)return
    prune(start)
    if(buckets.at(-1)?.start!==start)buckets.push({start,...blank()})
    const bucket=buckets.at(-1)
    if(bucket[category]<maximum)bucket[category]++
    dirty=true
  }
  function flush(force=false){
    try{
      const t=clock(),start=floor(t)
      if(!time(t)||start<last||start<buckets.at(-1)?.start||(!force&&!dirty&&start-last<30000))return
      const current=directory(dir)
      check(current&&current.dev===root.dev&&current.ino===root.ino)
      prune(start)
      save(dir,site,start,buckets)
      dirty=false
      last=start
    }catch{/* A failed or missing heartbeat becomes stale. Site responses are independent. */}
  }
  function start(){
    if(timer)return
    flush(true)
    timer=setInterval(flush,5000)
    timer.unref()
  }
  function close(){
    clearInterval(timer)
    timer=undefined
    flush(true)
  }
  return {count,start,close}
}

const sum=counts=>categories.reduce((n,k)=>n+counts[k],0)
function snapshot(site,state,observedAt=null){
  return {site,state,observedAt,counts:blank(),total:0}
}
function observe(dir,site,now){
  try{
    const data=load(dir,site,now)
    if(!data)return snapshot(site,'unavailable')
    if(now-data.observedAt>staleMs)return snapshot(site,'stale',data.observedAt)
    const result=snapshot(site,'observed',data.observedAt)
    for(const bucket of data.buckets)if(bucket.start>floor(now)-windowMs)
      for(const key of categories)result.counts[key]+=bucket[key]
    result.total=sum(result.counts)
    return result
  }catch{return snapshot(site,'invalid')}
}

// Read-only. Missing coverage is never presented as a fresh zero.
export function readSiteSignals(dir,now=Date.now()){
  const result={state:'not configured',windowSeconds:windowMs/1000,sites:[],counts:blank(),total:0}
  if(dir===undefined||dir===null)return result
  try{
    check(time(now))
    const root=directory(dir)
    result.sites=names.map(site=>root?observe(dir,site,now):snapshot(site,'unavailable'))
  }catch{result.sites=names.map(site=>snapshot(site,'invalid'))}
  const fresh=result.sites.filter(row=>row.state==='observed')
  for(const row of fresh)for(const key of categories)result.counts[key]+=row.counts[key]
  result.total=sum(result.counts)
  result.state=fresh.length===names.length?'observed':fresh.length?'partial':
    result.sites.some(row=>row.state==='invalid')?'invalid':
    result.sites.some(row=>row.state==='stale')?'stale':'unavailable'
  return result
}
