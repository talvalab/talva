// Read a public, idle test recipient. This script cannot sign or broadcast.
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {walletServer} from '../apps/wallet-mobile/server.mjs'
import {accountQuery,balanceSnapshot} from '../apps/wallet-mobile/model.mjs'
import {Devnet,decodeAddress} from '../packages/sdk/index.ts'

assert.equal(process.argv.length,3,'Supply one public test address from the work round')
const genesis=process.env.TALVA_GENESIS
const query=await accountQuery(process.argv[2],genesis)
const server=walletServer({TALVA_GENESIS:genesis})
server.listen(0,'127.0.0.1')
try{
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const res=await fetch(origin+'/api/balance',{method:'POST',body:JSON.stringify(query),
    headers:{origin,'content-type':'application/json','x-talva-view':'1'},redirect:'error',signal:AbortSignal.timeout(10000)})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'no-store')
  const snapshot=await res.json()
  const {tlv,height}=balanceSnapshot(query,snapshot)
  const balances=await Promise.all([18545,18555,18565,18575].map(async port=>{
    const node=await Devnet.connect('http://127.0.0.1:'+port,genesis)
    return (await node.account(decodeAddress(query.address))).balance
  }))
  assert.ok(balances.every(b=>b===snapshot.atlv)&&BigInt(snapshot.atlv)>0n)
  console.log(JSON.stringify({...query,tlv,height,atlv:snapshot.atlv,matchingNodes:balances.length}))
}finally{
  server.close()
}
