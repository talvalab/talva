import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {approve,binding,id,newPolicy,publicID,toPublic} from '../../services/control-plane/policy.mjs'
import {siteNames,siteOperations,writeSiteTrust} from '../../services/control-plane/operations.mjs'
import {createSite} from './server.mjs'
import {sites} from './sites.mjs'

const pair=()=>generateKeyPairSync('ml-dsa-65')
const keys=length=>Array.from({length},()=>toPublic(pair().publicKey))
const owner=pair().privateKey
const policy=newPolicy({owner:toPublic(owner),company:keys(5),recovery:keys(3),community:keys(9),release:keys(5)})
function configure(t){
  const root=mkdtempSync(join(tmpdir(),'talva-site-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const env={TALVA_SITE_TRUST:join(root,'pin.json'),TALVA_SITE_OPERATIONS:join(root,'ops')}
  const ops=siteOperations(env.TALVA_SITE_OPERATIONS,policy,{create:true})
  writeSiteTrust(env.TALVA_SITE_TRUST,policy)
  return {env,command(site,mode,expectedRevision){
    const now=Date.now()
    const challenge={...binding(policy),kid:publicID(policy.owner),action:'maintenance',issued:now,
      expires:now+60000,nonce:id(),sessionTag:null,data:{site,mode,expectedRevision,durationSeconds:mode==='pause'?180:0}}
    const proof=approve(owner,'owner',challenge)
    ops.publish({challenge,proof})
    return {challenge,proof}
  }}
}
async function start(t,env,site,passApi){
  const server=createSite(env,{site,passApi})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  return (path='/',method='GET')=>fetch('http://127.0.0.1:'+server.address().port+path,{method,redirect:'manual'})
}

test('maintenance configuration requires a specific listener, separate public pins and an operations path',async t=>{
  assert.deepEqual(siteNames,Object.keys(sites))
  const {env}=configure(t)
  assert.throws(()=>createSite(env))
  for(const key of Object.keys(env))assert.throws(()=>createSite({[key]:env[key]},{site:'pay'}))
  assert.throws(()=>createSite({...env,TALVA_SITE_TRUST:env.TALVA_SITE_OPERATIONS},{site:'pass'}))
  const normal=await start(t,{},'pay')
  const r=await normal('/','HEAD')
  assert.equal(r.status,200)
  assert.equal(r.headers.get('x-talva-site'),'pay')
  assert.equal(await r.text(),'')
})

test('one signed operation blocks only its intended company listener and never reveals control data',async t=>{
  const {env,command}=configure(t)
  const market=await start(t,env,'market'),scan=await start(t,env,'scan')
  assert.equal((await market('/api/market/snapshot')).status,200)
  const {challenge,proof}=command('market','pause',0)
  for(const [path,method] of [['/','GET'],['/','HEAD'],['/market/market.mjs','GET'],['/api/market/snapshot','GET'],['/api/market/orders','POST']]){
    const r=await market(path,method)
    assert.equal(r.status,503)
    assert.equal(r.headers.get('x-talva-site'),'market')
    assert.equal(r.headers.get('retry-after'),'30')
    assert.equal(r.headers.get('cache-control'),'no-store')
    assert.equal(r.headers.get('set-cookie'),null)
    const response=await r.text()
    if(method==='HEAD')assert.equal(response,'')
    else if(path.startsWith('/api/'))assert.deepEqual(JSON.parse(response),{error:'maintenance'})
    else assert.match(response,/Temporarily unavailable/)
    const all=response+JSON.stringify([...r.headers])
    for(const secret of [challenge.nonce,proof.kid,proof.signature,policy.owner,policy.origin,policy.instance,env.TALVA_SITE_TRUST])
      assert.ok(!all.includes(secret))
  }
  const separate=await scan()
  assert.equal(separate.status,200)
  assert.equal(separate.headers.get('x-talva-site'),'scan')
  const restart=await start(t,env,'market')
  assert.equal((await restart()).status,503)
  command('market','resume',1)
  assert.equal((await restart('/','HEAD')).status,200)
  assert.equal((await market('/api/market/snapshot')).status,200)
  for(const path of ['/pin.json','/market.json','/market.revisions','/operations.mjs','/private/overview','/api/owner'])
    assert.equal((await market(path)).status,404)
})

test('a damaged public snapshot fails closed on that site before an API callback executes',async t=>{
  const {env,command}=configure(t)
  let calls=0
  const pass=await start(t,env,'pass',(_req,res)=>{calls++;res.end('ok')})
  const pay=await start(t,env,'pay')
  const api=()=>pass('/api/talva-pass/challenge','POST')
  assert.equal((await api()).status,200)
  command('pass','pause',0)
  assert.equal((await api()).status,503)
  command('pass','resume',1)
  assert.equal((await api()).status,200)
  writeFileSync(join(env.TALVA_SITE_OPERATIONS,'pass.json'),'{"incomplete":true}')
  assert.equal((await api()).status,503)
  assert.equal((await pass()).status,503)
  assert.equal(calls,2)
  assert.equal((await pay()).status,200)
})
