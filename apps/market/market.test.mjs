import test from 'node:test'
import assert from 'node:assert/strict'
import {sample,checkSnapshot,preview,depth,decimal,units} from './model.mjs'
import {createMarket} from '../../services/market/engine.mjs'

test('fail closed on different pairs, non-paper snapshots or changed fees',()=>{
 assert.equal(checkSnapshot(sample),sample)
 for(const patch of [{simulation:false},{pair:'TLV/USDT'},{feeBps:1},{account:'key'}, {asks:[{price:'bad'}]}])
  assert.throws(()=>checkSnapshot({...sample,...patch}))
})
test('strict integer tick arithmetic even for smallest trades',()=>{
 assert.equal(decimal(units('0.01')*units('0.01'),4),'0.0001')
 for(const price of ['0','-1','1e2','1.000','01','1,1','10000000',1,NaN,null])
  assert.throws(()=>preview(sample,{type:'ioc',side:'buy',price,quantity:'1'}))
})
test('quote agrees with engine for partial fills, expiry and resting volume',()=>{
 for(const side of ['buy','sell'])for(const type of ['limit','ioc'])for(const quantity of ['0.01','1','50.55','100.01']){
  const engine=createMarket()
  const input={type,side,price:side==='buy'?'1.02':'0.98',quantity}
  const q=preview(engine.snapshot(),input)
  const {receipt}=engine.submit(input)
  assert.equal(q.total,receipt.notional)
  assert.equal(q.filled,receipt.filled)
  assert.equal(q.expires,receipt.cancelled)
  assert.equal(q.resting,receipt.remaining)
 }
})
test('ticket flags self-crossing, insufficient funds, empty depth',()=>{
 const engine=createMarket()
 const t={type:'limit',side:'buy',price:'1.00',quantity:'10'}
 engine.submit(t)
 const snapshot={...engine.snapshot(),account:'test'}
 assert.equal(preview(snapshot,{...t,side:'sell'}).selfTrade,true)
 assert.equal(preview(snapshot,{...t,quantity:'990.01'}).sufficient,false)
 assert.equal(depth({bids:[],asks:[]}).peak,0n)
 const d=depth(snapshot)
 assert.equal(d.left.at(-1).sum,d.right.at(-1).sum+1000n)
})
