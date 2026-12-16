import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {createSite,adapter} from './server.mjs'
import {messages,pages} from '../../packages/i18n/public.mjs'

async function start(t,s){
  s.listen(0,'127.0.0.1')
  await once(s,'listening')
  t.after(()=>{s.close();s.closeAllConnections()})
  return 'http://127.0.0.1:'+s.address().port
}
const disconnected={TALVA_NODE_URL:'http://127.0.0.1:1',TALVA_APP_URL:'http://127.0.0.1:1'}
test('local gateway serves only the read-only public files and safe routes',async t=>{
 const base=await start(t,createSite(disconnected))
 for(const path of ['/','/explorer/','/asset-studio/','/asset-studio/studio.mjs','/asset-studio/studio.css','/copy.mjs','/ui.css','/tokens.css','/scan.mjs','/policy.json','/mark.svg','/ui.mjs','/site.mjs']){
   const response=await fetch(base+path)
   assert.equal(response.status,200,path)
   assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/)
   assert.ok((await response.text()).length>40)
 }
 assert.equal((await fetch(base+'/api/status')).status,503)
 assert.equal((await fetch(base+'/api/status',{method:'POST'})).status,405)
 assert.equal((await fetch(base+'/asset-studio/',{method:'POST'})).status,405)
 assert.equal((await fetch(base+'/asset-studio/studio.mjs',{method:'HEAD'})).status,200)
 assert.equal((await fetch(base+'/asset-studio',{redirect:'manual'})).headers.get('location'),'/asset-studio/')
 for(const path of ['/server.mjs','/api/owner','/api/tx/ff','/api/account/%2F','/api/block/0','/api/validators/10001','/api/status?target=other','/v1/accounts/me']){
   assert.ok([400,404].includes((await fetch(base+path)).status),path)
 }
 for(const value of ['https://example.com','http://127.0.0.1/admin','http://user@127.0.0.1','file:///tmp/file'])
   assert.throws(()=>adapter({TALVA_NODE_URL:value}))
})
test('Comet and app fixtures: explicit public fields, commit counts and genesis mismatch',async t=>{
 const network='talva-devnet-1', hash='a'.repeat(64), header={height:'7',chain_id:network}
 const routes={
  '/status':{node_info:{network,version:'test'},sync_info:{latest_block_height:'7'}},
  '/genesis':{genesis:{chain_id:network}},
  '/block?height=7':{block_id:{hash},block:{header,data:{txs:['eA==']}}},
  '/commit?height=7':{signed_header:{header,commit:{height:'7',block_id:{hash},signatures:[{block_id_flag:2,signature:'x'},{block_id_flag:1}]}}},
  '/validators?height=7&page=1&per_page=10':{block_height:'7',validators:[{address:'xyz',voting_power:'8',secret:'hidden'}],total:'1'},
  '/v1/status':{network,chainId:771811,genesis:hash,fees:{rewards:'17',private:'hidden'}},
  ['/v1/contracts/0x'+'a'.repeat(40)]:{code:'0x6000',balance:'123'},
  '/v1/accounts/alice':{id:'alice',balance:'99999999999999999999',secret:'hidden'},
  ['/v1/receipts/'+hash]:{txId:hash,height:7,secret:'hidden'}
 }
 const url=await start(t,createServer((req,res)=>{
   const r=routes[req.url]
   if(!r)res.statusCode=404
   res.end(JSON.stringify(req.url.startsWith('/v1/')?r:{result:r}))
 }))
 const config={TALVA_NODE_URL:url,TALVA_APP_URL:url}
 const run=adapter(config)
 const status=await run('/api/status')
 assert.deepEqual(status.app.fees,{rewards:'17'})
 assert.equal(status.height,'7')
 const contract=await run('/api/contract/0x'+'a'.repeat(40))
 assert.equal(contract.codeSize,2)
 assert.equal(contract.codeHash.length,64)
 const block=await run('/api/block/7')
 assert.equal(block.signatures,1)
 assert.equal(block.transactions,1)
 routes['/commit?height=7'].canonical=false
 assert.equal((await run('/api/block/7')).signatures,undefined)
 delete routes['/commit?height=7'].canonical
 assert.equal(block.txs[0].length,64)
 assert.equal((await run('/api/validators/1')).validators[0].power,'8')
 assert.deepEqual(await run('/api/account/alice'),{id:'alice',balance:'99999999999999999999'})
 assert.deepEqual(await run('/api/tx/'+hash),{txId:hash,height:7})
 delete routes['/v1/receipts/'+hash]
 routes['/tx?hash=0x'+hash]={hash,height:'7',tx_result:{code:0,gas_used:'42'}}
 assert.deepEqual(await run('/api/tx/'+hash),{txId:hash,height:'7',gasUsed:'42',receipt:'unavailable'})
 routes['/v1/status'].chainId=1
 await assert.rejects(run('/api/status'),{status:409})
 routes['/v1/status'].chainId=771811
 await assert.rejects(adapter({...config,TALVA_GENESIS_SHA256:hash})('/api/status'),{status:409})
 routes['/genesis'].genesis.changed=true
 await assert.rejects(run('/api/status'),{status:409})
})
test('public copy uses nonempty English strings only',()=>{
 for(const entry of [...Object.values(messages),...Object.values(pages).flat()]){
   assert.ok(typeof entry==='string'&&entry.trim())
   assert.doesNotMatch(entry,/\p{Script=Georgian}/u)
 }
})
test('orange brand, neutral themes and readable text on surfaces and actions',async()=>{
 const palette=await readFile(new URL('../../packages/design-tokens/talva.css',import.meta.url),'utf8');
 const ratio=(a,b)=>{
   const luminance=h=>h.match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
   const ls=[luminance(a),luminance(b)].sort((x,y)=>y-x); return (ls[0]+.05)/(ls[1]+.05);
 };
 const tokens=block=>Object.fromEntries([...block.matchAll(/--([\w-]+):#([a-f\d]{6})\b/ig)].map(([,name,hex])=>[name,hex.toLowerCase()]))
 const [light,dark]=palette.split(':root[data-theme="dark"]')
 const base=tokens(light)
 assert.equal(base.brand,'ff7300')
 assert.equal(base.paper,'ffffff')
 assert.equal(tokens(dark).paper,'101010')
 for(const theme of [base,{...base,...tokens(dark)}]){
   for(const [fg,bg] of [['on-brand','brand'],['accent','paper'],['accent','accent-wash'],['accent','panel'],['ink','paper'],['muted','paper']]){
     assert.ok(ratio(theme[fg],theme[bg])>=4.5,fg+' on '+bg)
   }
 }
 assert.ok(ratio(base['accent-display'],base.paper)>=3)
 assert.ok(ratio(base.brand,tokens(dark).paper)>=3)
 for(const source of ['mark.svg','../../packages/brand/coin.svg']){
   const svg=await readFile(new URL(source,import.meta.url),'utf8')
   const colors=[...svg.matchAll(/#([a-f\d]{6})\b/ig)].map(([,hex])=>hex.toLowerCase())
   assert.deepEqual(new Set(colors),new Set([base.brand,'ffffff']))
 }
})

test('local guides and brand assets stay on the public allowlist',async t=>{
 const {guides}=await import('../../packages/i18n/guides.mjs')
 const base=await start(t,createSite(disconnected))
 for(const path of ['/docs','/docs/']){
   const r=await fetch(base+path,{redirect:'manual'})
   assert.equal(r.status,308)
   assert.equal(r.headers.get('location'),'/#docs')
 }
 for(const guide of Object.values(guides)){
   for(const entry of [guide.title,guide.lead,guide.setup,guide.check]){
     assert.ok(typeof entry==='string'&&entry.trim())
     assert.doesNotMatch(entry,/\p{Script=Georgian}/u)
   }
   assert.ok(guide.command.trim())
   assert.ok(guide.link==='scan'||Object.hasOwn(pages,guide.link))
   assert.ok((await readFile(new URL('../../'+guide.file,import.meta.url))).length)
   assert.equal((await fetch(base+'/brand/'+guide.mark+'.svg')).status,200)
 }
 for(const route of ['/library.mjs','/guides.mjs','/brand/talva-lockup.svg','/brand/talva-lockup-inverse.svg','/preview.png','/preview-dark.png'])
   assert.equal((await fetch(base+route)).status,200,route)
 for(const size of [32,128,512]){
   const r=await fetch(base+'/brand/tlv-'+size+'.png')
   assert.equal(r.status,200)
   assert.match(r.headers.get('content-type'),/^image\/png/)
   const png=Buffer.from(await r.arrayBuffer())
   assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[size,size])
 }
 for(const route of ['/docs/operations/launch.md','/brand/check.py','/services/control-plane/README.md','/brand/owner.svg','/brand/tlv-16.png'])
   assert.equal((await fetch(base+route)).status,404,route)
})

test('Talva Pass API has an explicit local, injected deployment boundary', async t => {
 const a = await start(t,createSite(disconnected))
 for(const path of ['/api/talva-pass/info','/api/talva-pass/challenge','/api/talva-pass/verify'])
   assert.equal((await fetch(a+path)).status,503)
 assert.equal((await fetch(a+'/talva-pass',{redirect:'manual'})).headers.get('location'),'/talva-pass/')
 const calls=[]
 const b = await start(t,createSite(disconnected,{passApi(req,res){
   calls.push([req.method,req.url])
   res.writeHead(204);res.end()
 }}))
 assert.equal((await fetch(b+'/api/talva-pass/info')).status,204)
 assert.equal((await fetch(b+'/api/talva-pass/challenge',{method:'POST'})).status,204)
 assert.equal((await fetch(b+'/api/talva-pass/info',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403)
 assert.equal((await fetch(b+'/api/talva-pass/info?rpc=x')).status,404)
 assert.deepEqual(calls,[['GET','/api/talva-pass/info'],['POST','/api/talva-pass/challenge']])
})
