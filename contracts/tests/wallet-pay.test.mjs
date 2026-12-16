import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {address} from '../../packages/sdk/index.ts'
import {serve,session,sessionPlan} from '../consumer/wallet-pay.mjs'
import {makePlan} from '../../apps/site/split/model.mjs'
const roster=['1','2','3'].map(c=>address(c.repeat(64)))
const info={roster}
const text=JSON.stringify(await makePlan('equal','12',roster.map(address=>({address}))))
const approval=({review,hash})=>JSON.stringify({review,hash})

test('disposable browser payments bind roster, budget and exact terms',async()=>{
  assert.equal(sessionPlan(text,roster).totalAtlv,'12000000000000000000')
  assert.throws(()=>sessionPlan(text,roster.slice(1)))
  assert.throws(()=>sessionPlan(text.slice(0,-1)+',"contract":"other"}',roster))
  const over=await makePlan('equal','20.000000000000000001',roster.map(address=>({address})))
  assert.throws(()=>sessionPlan(JSON.stringify(over),roster),/20 TLV/)
})

test('decline, expiration and stale confirmation leave the payer unused',async()=>{
  let clock=0,calls=0
  const c=session({info,settle:()=>{calls++}},()=>clock)
  const first=await c.act('prepare',text)
  await c.act('cancel',approval(first))
  const second=await c.act('prepare',text)
  await assert.rejects(c.act('confirm',approval(first)))
  await assert.rejects(c.act('confirm',approval({...second,hash:'f'.repeat(64)})))
  clock=120_000
  await assert.rejects(c.act('confirm',approval(second)))
  await c.act('cancel',approval(second))
  clock=1_200_000
  await assert.rejects(c.act('prepare',text))
  assert.equal(calls,0)
})

test('parallel confirmations and retries after a lost response cannot submit twice',async()=>{
  let calls=0
  const txId='d'.repeat(64)
  const c=session({info,settle:async(plan,notify)=>{
    ++calls
    notify(txId)
    await new Promise(r=>setTimeout(r,10))
    throw Error('reply lost')
  }})
  const review=approval(await c.act('prepare',text))
  const [first,second]=await Promise.allSettled([c.act('confirm',review),c.act('confirm',review)])
  assert.equal(first.value.phase,'unknown')
  assert.equal(second.status,'rejected')
  const latest=await c.act('status','{}')
  assert.equal(latest.txId,txId)
  await assert.rejects(c.act('confirm',review))
  await assert.rejects(c.act('prepare',text))
  assert.equal(calls,1)
})

test('the private session rejects other origins, private routes without a capability and oversized requests',async t=>{
  const {server,token}=serve({info,settle:async()=>{throw Error()}})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const base='http://127.0.0.1:'+server.address().port
  const post=(change={},body='{}')=>fetch(base+'/private/status',{method:'POST',body,
    headers:{'content-type':'application/json',origin:base,authorization:'Bearer '+token,...change}})
  for(const mod of [{origin:'http://example.test'},{authorization:''},{'content-type':'text/plain'}])
    assert.equal((await post(mod)).status,403)
  assert.equal((await post({},'x'.repeat(4097))).status,413)
  assert.equal((await fetch(base+'/private/status')).status,403)
  assert.equal((await fetch(base+'/api/owner')).status,404)
  assert.equal((await fetch(base+'/api/market/snapshot')).status,404)
  const result=await (await post()).json()
  assert.equal(result.phase,'ready')
  assert.deepEqual(result.info,info)
  assert(!JSON.stringify(result).includes(token))
})
