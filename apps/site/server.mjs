// Local-only public presentation gateway. Never proxy arbitrary requests, node secrets,
// signed payloads, validator RPC controls, owner APIs or privately stored account data.
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {resolve,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createMarketHTTP} from '../../services/market/http.mjs'
import {siteGuard} from '../../services/control-plane/operations.mjs'
import {localOrigin,sites} from './sites.mjs'
import {createSiteSignals} from './edge-signals.mjs'
const publicFiles = new Map([
  ['/split/','split/index.html'],
  ...['split.mjs','model.mjs','work.mjs','session.mjs','split.css'].map(file=>['/split/'+file,'split/'+file]),
  ['/talva-pass/','talva-pass/index.html'], ['/talva-pass/studio.mjs','talva-pass/studio.mjs'],
  ['/talva-pass/studio.css','talva-pass/studio.css'],
  ['/asset-studio/','asset-studio/index.html'], ['/asset-studio/studio.css','asset-studio/studio.css'],
  ['/asset-studio/studio.mjs','asset-studio/studio.mjs'],
  ['/market/','../market/index.html'], ['/market/market.mjs','../market/market.mjs'],
  ['/market/model.mjs','../market/model.mjs'], ['/market/market.css','../market/market.css'],
  ['/guides.mjs','../../packages/i18n/guides.mjs'], ['/library.mjs','library.mjs'],
  ...['talva','talva-lockup','talva-lockup-inverse','wallet','scan','pay','coin'].map(name=>['/brand/'+name+'.svg','../../packages/brand/'+name+'.svg']),
  ...[32,128,512].map(size=>['/brand/tlv-'+size+'.png','../../packages/brand/tlv-'+size+'.png']),
  ['/', 'index.html'], ['/explorer/','../explorer/index.html'], ['/site.mjs','site.mjs'],
  ['/explorer.mjs','../explorer/entry.mjs'], ['/sites.mjs','sites.mjs'],
  ['/scan.mjs','../explorer/scan.mjs'], ['/scan.css','../explorer/scan.css'], ['/ui.mjs','../../packages/ui/talva.mjs'],
  ['/ui.css','../../packages/ui/talva.css'], ['/tokens.css','../../packages/design-tokens/talva.css'],
  ['/copy.mjs','../../packages/i18n/public.mjs'], ['/policy.json','../../economics/policy/public.json'],
  ['/mark.svg','mark.svg'], ['/preview.png','preview-en.png'], ['/preview-dark.png','preview-dark.png']
])
const mime={png:"image/png",mjs:'text/javascript',html:'text/html',css:'text/css',json:'application/json',svg:'image/svg+xml'}
const reject=(status=400)=>{throw Object.assign(new Error('Unavailable'),{status})}
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/
const hex=/^(?:0x)?[a-f0-9]{64}$/i
function local(value) {
  const u=new URL(value)
  if(u.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)
    throw new Error('Expected a numeric loopback HTTP origin')
  return u.origin
}
function pick(data,keys) {
  if(!data||typeof data!=='object') reject(502)
  return Object.fromEntries(keys.filter(k=>typeof data[k]==='string'||(typeof data[k]==='number'&&Number.isSafeInteger(data[k]))).map(k=>[k,data[k]]))
}
async function read(origin,path,max=1024*1024) {
  const r=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(3000),headers:{accept:'application/json'}})
  if(!r.ok||!r.body) {await r.body?.cancel();reject(r.status===404?404:502)}
  const out=[]
  let bytes=0
  for await(const chunk of r.body) {
    bytes+=chunk.byteLength
    if(bytes>max) reject(502)
    out.push(chunk)
  }
  const value=JSON.parse(Buffer.concat(out).toString())
  if(!value||value.error) reject(502)
  return value
}
const digest=data=>createHash('sha256').update(data).digest('hex').toUpperCase()
function ordered(x){
  if(Array.isArray(x)) return x.map(ordered)
  if(x&&typeof x==='object') return Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])]))
  return x
}
function number(s) {
  if(!/^[1-9]\d{0,14}$/.test(s??'')) reject()
  return Number(s)
}
function query(path){
  const route=path.split('/')[2], val=path.split('/')[3]
  if(!/^\/api\/(?:status|block\/[0-9]+|validators\/[0-9]+|tx\/[a-fA-F0-9]+|account\/[a-zA-Z0-9._:-]+|contract\/0x[a-fA-F0-9]{40})$/.test(path)) reject(404)
  if((route==='account'&&!idPattern.test(val))||(route==='tx'&&!hex.test(val))) reject()
  if(route==='block'||route==='validators') number(val)
  if(route==='validators'&&Number(val)>10000) reject()
  return {route,val}
}
export function adapter(env=process.env) {
  const node=local(env.TALVA_NODE_URL||'http://127.0.0.1:26657')
  const app=local(env.TALVA_APP_URL||'http://127.0.0.1:18545')
  const network=env.TALVA_CHAIN_ID||'talva-devnet-1', pin=env.TALVA_GENESIS_SHA256?.toLowerCase()
  if(!/^talva-devnet-[a-z0-9-]+$/.test(network)||(pin&&!/^[0-9a-f]{64}$/.test(pin))) throw new Error('Expected development chain and optional 64-character genesis fingerprint')
  const rpc=async(path,size)=>(await read(node,path,size)).result
  let pinned=pin, appFingerprint
  return async path=>{
    const {route,val}=query(path)
    const [nodeStatus,appStatus]=await Promise.all([rpc('/status').catch(()=>null),read(app,'/v1/status').catch(()=>null)])
    if(!nodeStatus&&!appStatus) reject(503)
    if((nodeStatus&&nodeStatus.node_info?.network!==network)||(appStatus&&(appStatus.network!==network||appStatus.chainId!==771811))) reject(409)
    if(nodeStatus){
      const g=(await rpc('/genesis',16*1024*1024)).genesis
      if(g?.chain_id!==network) reject(409)
      const fingerprint=digest(JSON.stringify(ordered(g))).toLowerCase()
      if(pinned&&pinned!==fingerprint) reject(409)
      pinned=fingerprint
    }
    if(appStatus) {
      if(!hex.test(appStatus.genesis)||appFingerprint&&appFingerprint!==appStatus.genesis) reject(409)
      appFingerprint=appStatus.genesis
    }
    const snapshot={network,observed:new Date().toISOString()}
    if(route==='status'){
      if(nodeStatus) Object.assign(snapshot,{height:nodeStatus.sync_info.latest_block_height,genesis:pinned,version:nodeStatus.node_info.version,catchingUp:nodeStatus.sync_info.catching_up})
      if(appStatus){
        snapshot.app=pick(appStatus,['network','chainId','genesis','height','stateRoot','supply','burned'])
        if(appStatus.pools) snapshot.app.pools=pick(appStatus.pools,['community','security','ecosystem','company','founder','rewardDust'])
        if(appStatus.fees) snapshot.app.fees=pick(appStatus.fees,['company','ecosystem','rewards','burn'])
      }
      return snapshot
    }
    if(route==='contract'){
      if(!appStatus) reject(503)
      const address=val.toLowerCase()
      const result=await read(app,'/v1/contracts/'+address)
      if(!/^0x(?:[0-9a-f]{2})*$/i.test(result.code)||!/^\d{1,80}$/.test(result.balance)) reject(502)
      const bytes=Buffer.from(result.code.slice(2),'hex')
      return {address,balance:result.balance,codeSize:bytes.length,codeHash:digest(bytes)}
    }
    if(route==='account'){
      if(!appStatus) reject(503)
      const result=await read(app,'/v1/accounts/'+encodeURIComponent(val))
      if(result.id!==val&&result.handle!==val) reject(409)
      const account=pick(result,['id','balance','nonce','keyVersion','handle','pending','release'])
      if(result.rewards!==undefined)account.claimable=result.rewards
      if(result.delegations){
        const values=Object.values(result.delegations)
        if(!values.every(v=>/^\d{1,80}$/.test(v)))reject(502)
        account.delegated=values.reduce((total,v)=>total+BigInt(v),0n).toString()
      }
      return account
    }
    if(route==='tx'){
      if(appStatus) {
        const receipt=await read(app,'/v1/receipts/'+val.toLowerCase()).catch(()=>null)
        if(receipt) {
          if(receipt.txId?.replace(/^0x/i,'').toLowerCase()!==val.toLowerCase()) reject(409)
          return pick(receipt,['txId','height','status','sender','to','value','fee','gasUsed','kind'])
        }
      }
      if(!nodeStatus) reject(503)
      const result=await rpc('/tx?hash=0x'+val,16*1024*1024)
      if(result.hash?.toLowerCase()!==val.toLowerCase()) reject(409)
      return {txId:result.hash,height:result.height,gasUsed:result.tx_result.gas_used,receipt:'unavailable'}
    }
    if(!nodeStatus) reject(503)
    if(route==='validators'){
      const height=number(nodeStatus.sync_info.latest_block_height)
      const set=await rpc('/validators?height='+height+'&page='+val+'&per_page=10')
      if(Number(set.block_height)!==height||set.validators.length>10) reject(409)
      return {height,total:set.total,validators:set.validators.map(v=>({address:v.address,power:v.voting_power,pubkey:v.pub_key?.type}))}
    }
    const [b,c]=await Promise.all([rpc('/block?height='+val,16*1024*1024),rpc('/commit?height='+val,16*1024*1024).catch(()=>null)])
    const header=b.block.header, hash=b.block_id.hash, proof=c?.signed_header
    if(header.chain_id!==network||String(header.height)!==val||!hex.test(hash)) reject(409)
    if(proof&&(proof.header?.chain_id!==network||String(proof.header?.height)!==val||String(proof.commit?.height)!==val||proof.commit?.block_id?.hash!==hash)) reject(409)
    // Comet can return a matching noncanonical commit at the latest block.
    // Keep the observed block visible but do not count that commit as evidence.
    const canonical=proof&&c.canonical!==false&&proof.commit?.canonical!==false;
    const txs=b.block.data?.txs||[]
    return {height:val,hash,time:header.time,stateRoot:header.app_hash,transactions:txs.length,
      signatures:canonical?proof.commit?.signatures?.filter(s=>s.block_id_flag===2&&s.signature).length:undefined,
      txs:txs.slice(0,100).map(tx=>digest(Buffer.from(tx,'base64')))}
  }
}
// A split listener serves exactly one root document. Assets still have to be
// individually listed in publicFiles. Never forward requests to another app.
function serves(site,path) {
  if (path==='/' || path==='/mark.svg' || path==='/tokens.css' || path==='/sites.mjs' || path.startsWith('/brand/')) return true
  if (path.startsWith('/split/')) return site==='pay'
  if (site==='studio') return path.startsWith('/asset-studio/') && path!=='/asset-studio/'
  if (site==='pass') return path.startsWith('/talva-pass/') && path!=='/talva-pass/'
  if (['/ui.mjs','/copy.mjs'].includes(path)) return true
  if (site==='market') return path.startsWith('/market/') && path!=='/market/'
  if (path==='/ui.css') return true
  if (site==='scan') return ['/explorer.mjs','/scan.mjs','/scan.css','/policy.json'].includes(path)
  if (site==='network' && ['/preview.png','/preview-dark.png','/policy.json'].includes(path)) return true
  return ['/site.mjs','/library.mjs','/guides.mjs'].includes(path)
}
// Observe completed responses without changing dispatch or any existing rejection.
// Only the fixed category crosses the telemetry boundary.
function blockedPolicy(req,status){
  if(status===405)return 'method'
  if(status===429)return 'rate'
  if(status===413)return 'size'
  if(status!==400&&status!==403)return
  const market=req.url.startsWith('/api/market/')
  if(status===400)return req.url.length>(market?160:512)?'size':undefined
  const host=req.headers.host,port=req.socket.localPort
  const valid=market?/^(?:localhost|127\.0\.0\.1):[0-9]{1,5}$/.test(host??'')&&Number(host.split(':').at(-1))===port:
    ['localhost','127.0.0.1'].some(h=>host===h+':'+port)
  if(!valid)return 'host'
  if(req.headers['sec-fetch-site']==='cross-site'||(market&&req.method==='POST'&&req.headers.origin!=='http://'+host))return 'origin'
}
export function createSite(env=process.env, {passApi,site,basePort=sites.network.port}={}){
  if (site!==undefined) localOrigin(site,basePort)
  let signals
  if(env.TALVA_SITE_SIGNALS!==undefined){
    try{
      const dir=env.TALVA_SITE_SIGNALS
      for(const reserved of [env.TALVA_SITE_OPERATIONS,env.TALVA_SITE_TRUST]){
        if(!reserved)continue
        const path=resolve(reserved)
        if(dir===path||dir.startsWith(path+sep)||path.startsWith(dir+sep))throw Error('Overlapping paths')
      }
      signals=createSiteSignals(dir,site)
    }
    catch{throw Error('Site signals require a split listener and a dedicated private directory')}
  }
  let maintenance
  if(env.TALVA_SITE_OPERATIONS!==undefined||env.TALVA_SITE_TRUST!==undefined){
    if(!site||!env.TALVA_SITE_OPERATIONS||!env.TALVA_SITE_TRUST)throw Error('Scoped sites require a maintenance directory and a dedicated trust pin')
    try{maintenance=siteGuard(env.TALVA_SITE_OPERATIONS,env.TALVA_SITE_TRUST,site)}
    catch{throw Error('Cannot load the site maintenance pin')}
  }
  const lookup=(!site||site==='network'||site==='scan') && adapter(env)
  let active=0
  const market=(!site||site==='market') && createMarketHTTP()
  const server=createServer(async(req,res)=>{
    if(signals)res.once('finish',()=>signals.count(blockedPolicy(req,res.statusCode)))
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    if(site)res.setHeader('X-Talva-Site',site)
    const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
    if(maintenance){
      let paused=true
      try{paused=maintenance()}catch{/* Unverifiable maintenance state keeps this listener offline. */}
      if(paused){
        res.setHeader('Retry-After','30')
        if(req.url.startsWith('/api/'))return json({error:'maintenance'},503)
        res.writeHead(503,{'Content-Type':'text/html; charset=utf-8'})
        return res.end(req.method==='HEAD'?undefined:'<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Talva · Maintenance</title><main><h1>Temporarily unavailable</h1><p>Please try again shortly.</p></main></html>')
      }
    }
    try {
      if(req.url.startsWith('/api/market/')){
        if(!market) reject(404)
        if(req.url.length>160)reject()
        return await market(req,res)
      }
      if(['/api/talva-pass/info','/api/talva-pass/challenge','/api/talva-pass/verify'].includes(req.url)){
        if(site && site!=='pass') reject(404)
        if(!['localhost','127.0.0.1'].some(h=>req.headers.host===h+':'+req.socket.localPort) ||
            req.headers['sec-fetch-site']==='cross-site') reject(403)
        if(!passApi) reject(503)
        return await passApi(req,res)
      }
      if(!['GET','HEAD'].includes(req.method)) reject(405)
      if(!['localhost','127.0.0.1'].some(h=>req.headers.host===h+':'+req.socket.localPort)) reject(403)
      if(req.headers['sec-fetch-site']==='cross-site'&&req.url.startsWith('/api/')) reject(403)
      if(req.url.length>512||!req.url.startsWith('/')||req.url.startsWith('//')) reject()
      const path=req.url.split('?')[0]
      if(site && !path.startsWith('/api/') && !serves(site,path)) reject(404)
      if(req.url==='/docs'||req.url==='/docs/') {res.writeHead(308,{Location:'/#docs'});return res.end()}
      if(req.url==='/talva-pass') {res.writeHead(308,{Location:'/talva-pass/'});return res.end()}
      if(req.url==='/asset-studio') {res.writeHead(308,{Location:'/asset-studio/'});return res.end()}
      if(req.url==='/split'&&(!site||site==='pay')) {res.writeHead(308,{Location:'/split/'});return res.end()}
      if(req.url==='/market') {res.writeHead(308,{Location:'/market/'});return res.end()}
      if(req.url==='/explorer') {res.writeHead(308,{Location:'/explorer/'});return res.end()}
      if(req.url.startsWith('/api/')){
        if(!lookup || (site==='network' && req.url!=='/api/status')) reject(404)
        if(active>=16) reject(429)
        active++
        try {return json(await lookup(req.url))} finally {active--}
      }
      const file=publicFiles.get(site && path==='/' ? sites[site].entry.split('#')[0] : path)
      if(!file) reject(404)
      let bytes=await readFile(new URL(file,import.meta.url))
      if (site && (path==='/'||path==='/split/')) {
        bytes=bytes.toString('utf8').replace('<html lang="en">',`<html lang="en" data-site="${site}" data-base-port="${basePort}">`)
      }
      res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]+'; charset=utf-8'})
      res.end(req.method==='HEAD'?undefined:bytes)
    }catch(e){
      const code=e.status??(e.code==='ENOENT'?404:503)
      json({error:code===409?'network-mismatch':'unavailable'},code)
    }
  })
  if(signals){
    server.on('listening',signals.start)
    server.on('close',signals.close)
  }
  return server
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=Number(process.env.TALVA_SITE_PORT??4173)
  if(!Number.isInteger(port)||port<1024||port>65535) throw new Error('Invalid TALVA_SITE_PORT')
  const server=createSite()
  server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port busy; set TALVA_SITE_PORT to a free port.':e.code);process.exitCode=1})
  server.listen(port,'127.0.0.1',()=>console.log('TALVA · http://127.0.0.1:'+port+'/'))
}
