import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createSite} from './server.mjs'
import {sites,siteLink,localOrigin} from './sites.mjs'

test('distinct site roots and ports preserve navigation and scan deep links',()=>{
  const names=Object.keys(sites)
  assert.equal(new Set(names.map(k=>sites[k].domain)).size,names.length)
  assert.equal(new Set(names.map(k=>localOrigin(k))).size,names.length)
  const ctx={site:'network',basePort:'30100'}
  for(const [name,{entry}] of Object.entries(sites)){
    assert.equal(siteLink(entry,{}),entry)
    assert.equal(siteLink(entry,ctx),localOrigin(name,30100)+'/')
  }
  assert.equal(siteLink('/explorer/#block/42',ctx),'http://127.0.0.1:30101/#block/42')
  assert.equal(siteLink('/#docs/sdk',ctx),'http://127.0.0.1:30104/#sdk')
  assert.equal(siteLink('/split/',ctx),'http://127.0.0.1:30105/split/')
  assert.equal(siteLink('/#network',ctx),'http://127.0.0.1:30100/#network')
  for (const url of ['#block/42','/api/status','https://example.com']) assert.equal(siteLink(url,ctx),url)
  for (const site of ['owner','constructor','rpc','']) assert.throws(()=>createSite({},{site}))
  for (const base of [1023,65535,1.5,NaN]) assert.throws(()=>localOrigin('network',base))
})

const assets={
  network:'/preview.png',scan:'/explorer.mjs',wallet:'/site.mjs',pay:'/site.mjs',
  docs:'/library.mjs',market:'/market/market.mjs',studio:'/asset-studio/studio.mjs',pass:'/talva-pass/studio.mjs'
}
for (const [site,asset] of Object.entries(assets)) {
  test(site+' only serves its own document and API scope', async t=>{
    const env={TALVA_NODE_URL:'http://127.0.0.1:1',TALVA_APP_URL:'http://127.0.0.1:1'}
    const server=createSite(env,{site,basePort:24153})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    t.after(()=>{server.close();server.closeAllConnections()})
    const base='http://127.0.0.1:'+server.address().port
    const status=async(path,code)=>{
      const r=await fetch(base+path,{redirect:'manual'})
      assert.equal(r.status,code,site+' '+path)
      await r.body?.cancel()
    }
    const html=await (await fetch(base+'/')).text()
    assert.ok(html.includes('data-site="'+site+'" data-base-port="24153"'))
    assert.ok(!html.includes('https://talva'))
    await status(asset,200)
    for(const path of ['/split/','/split/split.mjs','/split/model.mjs','/split/work.mjs','/split/session.mjs','/split/split.css'])
      await status(path,site==='pay'?200:404)
    await status('/split/model.test.mjs',404)
    for (const route of ['/owner/','/api/owner','/server.mjs','/explorer/','/talva-pass/','/market/','/asset-studio/','/docs/','/v1/status']) await status(route,404)
    await status('/api/status',site==='network'||site==='scan'?503:404)
    await status('/api/block/1',site==='scan'?503:404)
    await status('/api/market/snapshot',site==='market'?200:404)
    await status('/api/talva-pass/info',site==='pass'?503:404)
    await status('/scan.mjs',site==='scan'?200:404)
    await status('/market/model.mjs',site==='market'?200:404)
  })
}
