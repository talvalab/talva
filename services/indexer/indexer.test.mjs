import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, heightOf, parseBlock } from './store.mjs';
import { genesisId, rpcOrigin, synchronize } from './server.mjs';
const g = {chain_id:'talva-devnet-1', app_state:{root:'test fixture only'}};
const expected=genesisId(g), chain=g.chain_id, time='2026-12-12T00:00:00Z';
const one='1'.repeat(64), two='2'.repeat(64), three='3'.repeat(64);
function fixture(h, current, previous) {
  const header={chain_id:chain,height:String(h),time,last_block_id:{hash:previous}};
  return {block:{block:{header,data:{txs:[]}},block_id:{hash:current}},commit:{canonical:true,signed_header:{header,commit:{height:String(h),block_id:{hash:current}}}}};
}
function fakeRPC(genesis = g, blocks = [fixture(1,one,''),fixture(2,two,one)]) {
  return async (method,height) => {
    if (method==='genesis') return {genesis};
    if (method==='status') return {node_info:{network:genesis.chain_id},sync_info:{latest_block_height:'3',catching_up:false}};
    return blocks[height-1][method];
  };
}
test('finalized rows persist, identity is bound, replay is idempotent and pagination stable', async t => {
  const temp=mkdtempSync(join(tmpdir(),'talva-index-test-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const path=join(temp,'data.sqlite');
  let store = new Store(path,chain,expected);
  assert.deepEqual(await synchronize({store,rpc:fakeRPC(),chain,expected,batch:1}),{tip:3,indexed:1});
  store.close();
  assert.throws(()=>new Store(path,chain,three),/another network/);
  store = new Store(path,chain,expected);
  try {
    assert.deepEqual(await synchronize({store,rpc:fakeRPC(),chain,expected}),{tip:3,indexed:2});
    assert.equal(store.page(3,1)[0].hash,two);
    assert.equal(store.page(2,1)[0].hash,one);
    assert.equal(store.page(1,1).length,0);
    assert.deepEqual(await synchronize({store,rpc:fakeRPC(),chain,expected}),{tip:3,indexed:2});
  } finally { store.close(); }
});
test('conflicting finalized observation preserves durable records', async () => {
  const store = new Store(':memory:',chain,expected);
  try {
    await synchronize({store,rpc:fakeRPC(),chain,expected});
    const divergent=fakeRPC(g,[fixture(1,one,''),fixture(2,three,one)]);
    await assert.rejects(synchronize({store,rpc:divergent,chain,expected}),/Finalized contradiction/);
    assert.equal(store.last().hash,two);
  } finally { store.close(); }
});
test('wrong genesis and noncanonical commit are rejected before writing', async () => {
  const store=new Store(':memory:',chain,expected);
  const {block,commit}=fixture(1,one,'');
  try {
    await assert.rejects(synchronize({store,rpc:fakeRPC({...g,app_state:{other:1}}),chain,expected}),/genesis/);
    assert.throws(()=>parseBlock(chain,block,{...commit,canonical:false}),/canonical/);
    assert.equal(store.last(),null);
  } finally { store.close(); }
});
test('network fetch is bound to numeric loopback and heights are bounded',()=>{
  assert.equal(rpcOrigin('http://127.0.0.1:26657'),'http://127.0.0.1:26657');
  for (const x of ['https://example.com','http://localhost:26657','http://127.0.0.1/path','http://x@127.0.0.1/']) assert.throws(()=>rpcOrigin(x));
  for (const x of ['-1','0','12.1','9007199254740992',null]) assert.throws(()=>heightOf(x));
});
test('refresh binds the returned row to the requested height', async () => {
  const store=new Store(':memory:',chain,expected);
  try {
    const rpc=fakeRPC();
    await synchronize({store,rpc,chain,expected});
    const earlier=(method,h)=>rpc(method,h===2 ? 1 : h);
    await assert.rejects(synchronize({store,rpc:earlier,chain,expected}),/heights disagree/);
    assert.equal(store.last().height,2);
  } finally { store.close(); }
});
test('replay checks time and transaction count without replacing the original observation', async () => {
  const store=new Store(':memory:',chain,expected);
  try {
    await synchronize({store,rpc:fakeRPC(),chain,expected});
    const row=store.page(3,1)[0];
    const changedTime=fixture(2,two,one), changedCount=fixture(2,two,one);
    changedTime.block.block.header.time='2026-12-12T00:00:01Z';
    changedCount.block.block.data.txs=['YQ=='];
    for (const changed of [changedTime,changedCount]) {
      const rpc=fakeRPC(g,[fixture(1,one,''),changed]);
      await assert.rejects(synchronize({store,rpc,chain,expected}),/Finalized contradiction/);
      assert.deepEqual(store.page(3,1)[0],row);
    }
    assert.deepEqual(await synchronize({store,rpc:fakeRPC(),chain,expected}),{tip:3,indexed:2});
    assert.deepEqual(store.page(3,1)[0],row);
  } finally { store.close(); }
});
