import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {request} from 'node:http'
import {chmodSync,linkSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,statSync,
  symlinkSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createSiteSignals,readSiteSignals} from './edge-signals.mjs'
import {createSite} from './server.mjs'
import {sites} from './sites.mjs'

const posix={skip:typeof process.geteuid!=='function'?'Private POSIX directory required':false}
const zero={host:0,origin:0,method:0,size:0,rate:0}
const now=1800000000000
function folder(t){
  const path=mkdtempSync(join(tmpdir(),'talva-signals-'))
  t.after(()=>rmSync(path,{recursive:true,force:true}))
  return path
}
const row=(snapshot,site)=>snapshot.sites.find(s=>s.site===site)

test('signals require a dedicated, existing private path and a known split listener',t=>{
  const dir=folder(t)
  assert.deepEqual(readSiteSignals(),{state:'not configured',windowSeconds:300,sites:[],counts:zero,total:0})
  assert.equal(readSiteSignals('relative').state,'invalid')
  assert.throws(()=>createSite({TALVA_SITE_SIGNALS:dir}))
  assert.throws(()=>createSite({TALVA_SITE_SIGNALS:join(dir,'missing')},{site:'network'}))
  assert.throws(()=>createSiteSignals(dir,'owner'))
  assert.throws(()=>createSiteSignals(dir,'../scan'))
  assert.deepEqual(readdirSync(dir),[])
})

test('bucketed counts survive restart, expire and distinguish absent, stale and fresh zero observations',posix,t=>{
  const dir=folder(t)
  let clock=now
  const open=()=>createSiteSignals(dir,'pay',()=>clock)
  const sample=()=>readSiteSignals(dir,clock)
  assert.equal(sample().state,'unavailable')
  const first=open()
  first.start()
  assert.equal(row(sample(),'pay').state,'observed')
  assert.equal(row(sample(),'pay').total,0)
  assert.equal(row(sample(),'market').state,'unavailable')
  for(const key of ['host','host','origin','method','size','rate','not-a-category','constructor','__proto__'])
    first.count(key)
  first.close()
  assert.equal(sample().state,'partial')
  assert.deepEqual(sample().counts,{...zero,host:2,origin:1,method:1,size:1,rate:1})
  clock+=10000
  const second=open()
  second.count('method')
  second.close()
  assert.equal(sample().total,7)
  clock+=90001
  assert.equal(sample().state,'stale')
  assert.equal(sample().total,0)
  assert.equal(row(sample(),'pay').observedAt,now+10000)
  clock=now+300000
  open().close()
  assert.deepEqual(sample().counts,{...zero,method:1})
  clock=now+310000
  open().close()
  assert.equal(sample().total,0)
  for(const name of Object.keys(sites))createSiteSignals(dir,name,()=>clock).close()
  assert.equal(sample().state,'observed')
  assert.equal(sample().sites.length,Object.keys(sites).length)
  assert.equal(readSiteSignals(dir,clock-1).state,'invalid')
})

test('one bounded snapshot per site retains at most 30 nonempty intervals',posix,t=>{
  const dir=folder(t)
  let t0=now
  const signals=createSiteSignals(dir,'scan',()=>t0)
  for(let i=0;i<70;i++){
    t0+=10000
    for(const name of Object.keys(zero))signals.count(name)
  }
  signals.close()
  const file=join(dir,'scan.signals.json')
  assert.deepEqual(readdirSync(dir),['scan.signals.json'])
  assert.equal(statSync(file).mode&0o777,0o600)
  assert.ok(statSync(file).size<=4096)
  assert.equal(JSON.parse(readFileSync(file)).buckets.length,30)
  assert.equal(readSiteSignals(dir,t0).total,150)
})

test('a running listener coalesces writes, publishes a heartbeat and stops updating after close',posix,t=>{
  const dir=folder(t)
  t.mock.timers.enable({apis:['setInterval']})
  let time=now
  const signals=createSiteSignals(dir,'docs',()=>time)
  const sample=()=>row(readSiteSignals(dir,time),'docs')
  const advance=ms=>{time+=ms;t.mock.timers.tick(ms)}
  signals.start()
  signals.count('method')
  advance(4999)
  assert.equal(sample().total,0)
  advance(1)
  assert.equal(sample().total,1)
  advance(25000)
  assert.equal(sample().observedAt,now+30000)
  signals.close()
  advance(100000)
  assert.equal(sample().state,'stale')
})

test('the read-only adapter rejects wrong scopes, times, data, permissions and links without reflecting contents',posix,t=>{
  const dir=folder(t),elsewhere=folder(t)
  const file=join(dir,'scan.signals.json'),other=join(elsewhere,'copy')
  const s=createSiteSignals(dir,'scan',()=>now)
  s.count('size')
  s.close()
  const good=readFileSync(file,'utf8'),base=JSON.parse(good)
  const bad=()=>{
    const view=readSiteSignals(dir,now)
    assert.equal(view.state,'invalid')
    assert.equal(view.total,0)
    assert.ok(!JSON.stringify(view).includes('private-marker'))
  }
  const bucket=base.buckets[0]
  for(const change of [{extra:'private-marker'},{site:'pass'},{observedAt:now+10000},{version:2},
    {buckets:[bucket,bucket]},{buckets:[{...bucket,extra:'private-marker'}]},
    {buckets:[{...bucket,host:1000001}]},{buckets:[{...bucket,rate:-1}]},{buckets:[{...bucket,start:now-300000}]}]){
    writeFileSync(file,JSON.stringify({...base,...change}))
    bad()
  }
  for(const raw of ['x'.repeat(4097),'{"site":"scan",'+good.slice(1),'{}']){writeFileSync(file,raw);bad()}
  writeFileSync(file,good)
  chmodSync(file,0o644);bad();chmodSync(file,0o600)
  linkSync(file,other);bad();unlinkSync(other)
  renameSync(file,other);symlinkSync(other,file);bad();unlinkSync(file)
  renameSync(other,file)
  assert.equal(readFileSync(file,'utf8'),good)
  const link=join(elsewhere,'link')
  symlinkSync(dir,link)
  assert.equal(readSiteSignals(link,now).state,'invalid')
  chmodSync(dir,0o755);bad();chmodSync(dir,0o700)
  writeFileSync(join(dir,'private-marker'),'')
  bad()
  assert.throws(()=>createSiteSignals(dir,'scan'))
})

// Only disposable loopback HTTP fixtures. The pass callback supplies deterministic
// response codes without using a real application, a live RPC or a traffic burst.
async function local(t,env,site,passApi){
  const server=createSite(env,{site,passApi})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port
  const close=()=>server.listening?new Promise(resolve=>server.close(resolve)):undefined
  t.after(close)
  function get(path,method='GET',headers={}){
    return new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,path,method,headers,agent:false},res=>{
        let text=''
        res.setEncoding('utf8')
        res.on('data',chunk=>{text+=chunk})
        res.on('end',()=>resolve({code:res.statusCode,text}))
      })
      req.on('error',reject)
      req.end()
    })
  }
  return {get,close}
}

test('the existing gateway keeps its responses and exports only anonymous counts through local files',posix,async t=>{
  const dir=folder(t),env={TALVA_SITE_SIGNALS:dir}
  const normal=await local(t,{},'network'),observed=await local(t,env,'network')
  const cases=[
    ['/',200],
    ['/network.signals.json',404],['/edge-signals.mjs',404],['/api/edge-signals',404],
    ['/?private-marker',405,'POST',{'Cookie':'fake=private-marker'}],
    ['/api/status',403,'GET',{'Sec-Fetch-Site':'cross-site'}],
    ['/',403,'GET',{Host:'localhost:0'}],
    ['/'+('x'.repeat(513)),400]
  ]
  for(const [path,code,method,headers] of cases){
    const before=await normal.get(path,method,headers)
    assert.equal(before.code,code)
    assert.deepEqual(await observed.get(path,method,headers),before)
  }
  await observed.close()
  const pass=await local(t,env,'pass',(req,res)=>{
    res.writeHead(req.method==='POST'?429:413)
    res.end()
  })
  assert.equal((await pass.get('/api/talva-pass/info','POST')).code,429)
  assert.equal((await pass.get('/api/talva-pass/info')).code,413)
  await pass.close()
  const market=await local(t,env,'market')
  assert.equal((await market.get('/api/market/snapshot','POST')).code,403)
  assert.equal((await market.get('/api/market/snapshot')).code,200)
  await market.close()
  const view=readSiteSignals(dir)
  assert.deepEqual(view.counts,{host:1,method:1,origin:2,size:2,rate:1})
  assert.equal(view.total,7)
  assert.equal(row(view,'network').total,4)
  assert.equal(row(view,'pass').total,2)
  assert.equal(row(view,'market').total,1)
  for(const name of readdirSync(dir)){
    const raw=readFileSync(join(dir,name),'utf8')
    for(const token of ['private-marker','localhost','127.0.0.1','/api/','POST','GET','Cookie','cross-site'])
      assert.ok(!raw.includes(token))
  }
})

test('loss of safe local storage does not alter an active listener',posix,async t=>{
  const dir=folder(t)
  const observed=await local(t,{TALVA_SITE_SIGNALS:dir},'docs')
  chmodSync(dir,0o755)
  assert.equal((await observed.get('/')).code,200)
  assert.equal((await observed.get('/','POST')).code,405)
  await observed.close()
  assert.equal(readSiteSignals(dir).state,'invalid')
})
