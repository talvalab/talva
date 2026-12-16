import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {cometGenesisPin, localGenesisPins, Observer, validateConfig} from './observer.mjs';

const GEN = {chain_id:'talva-devnet-1', app_state:{validators:['fixture-only'],policy:'lab'}};
const NET = GEN.chain_id;
const PINS = localGenesisPins(Buffer.from(JSON.stringify(GEN,null,2)));
const FAKE = 'a'.repeat(64);
const ALT = 'b'.repeat(64);
const never = () => { throw new Error('unexpected fixture call'); };
async function listen(t,handler) {
  const host = await new Promise(resolve=>{
    const server = createServer(handler);
    server.listen(0,'127.0.0.1',()=>resolve(server));
  });
  t.after(async()=>{ host.closeAllConnections(); await new Promise(r=>host.close(r)); });
  return 'http://127.0.0.1:'+host.address().port;
}
const json = (res,x)=>{ res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(x)); };
async function pair(t,label,kind='endpoint') {
  const defaults = ()=>({appGen:PINS.appGenesisSha256,cometGen:GEN,network:NET,appNetwork:NET,pand:FAKE,block:FAKE,
    appHeight:8,tip:8,live:true,catch:false,offset:0});
  let state=defaults();
  const calls=[];
  const app = await listen(t,(req,res)=>{
    calls.push(req.method+' app '+req.url);
    if (req.method!=='GET' || req.url!=='/v1/status') return never();
    if (!state.live) {res.statusCode=503;return res.end();}
    if (state.redirect) {res.writeHead(302,{'Location':state.redirect});return res.end();}
    if (state.oversized) {
      res.writeHead(200,{'Content-Type':'application/json'});
      res.write('x'.repeat(180*1024)); return res.end('x'.repeat(180*1024));
    }
    const payload={network:state.appNetwork,chainId:771811,genesis:state.appGen,height:state.appHeight,stateRoot:state.pand};
    if (state.delay) return setTimeout(()=>json(res,payload),state.delay);
    return json(res,payload);
  });
  const comet = await listen(t,(req,res)=>{
    calls.push(req.method+' comet '+req.url);
    if (!state.live) {res.statusCode=503;return res.end();}
    if (req.method!=='GET') return never();
    if (req.url==='/genesis') return json(res,{result:{genesis:state.cometGen}});
    if (req.url==='/status') return json(res,{result:{node_info:{network:state.network},sync_info:{
      catching_up:state.catch,latest_block_height:String(state.tip),latest_block_hash:state.block.toUpperCase(),
      latest_block_time:new Date(Date.now()+state.offset).toISOString()}}});
    return never();
  });
  return {source:{label,kind,app,comet},set:(v)=>{state={...state,...v};},reset:()=>{state=defaults();},calls};
}
function config(...sources) { return {...PINS,sources:sources.map(f=>f.source)}; }

test('app raw pin and Comet canonical pin must both be explicit and distinct in meaning', ()=>{
  assert.notEqual(PINS.appGenesisSha256,PINS.cometGenesisSha256);
  assert.equal(PINS.cometGenesisSha256,cometGenesisPin({app_state:{policy:'lab',validators:['fixture-only']},chain_id:NET}));
  assert.notEqual(PINS.cometGenesisSha256,cometGenesisPin({chain_id:NET,app_state:{policy:'other'}}));
  assert.throws(()=>validateConfig({network:NET,sources:[]}),/pins_required/);
});

test('only configured, canonical HTTPS or numeric loopback pairs allowed', ()=>{
  const s={source:{label:'a',kind:'endpoint',app:'https://rpc.test:18443',comet:'https://comet.test:26657'}};
  assert.equal(validateConfig(config(s)).sources[0].label,'a');
  const substitute = x=>config({source:{...s.source,app:x}});
  for(const x of ['http://rpc.test','http://localhost:18545','https://user:pw@rpc.test',
    'https://rpc.test/a','https://rpc.test?x','https://rpc.test/#x','http://127.1:18545','file:///tmp/foo',
    'http://127.0.0.1:18545']) assert.throws(()=>validateConfig(substitute(x)));
  assert.throws(()=>validateConfig(config(s,{source:{...s.source,label:'b'}})),/duplicate_or_mixed/);
  assert.throws(()=>validateConfig(config({source:{...s.source,kind:'local-node'}})),/local_source/);
});

test('primary observation reports no independent verification and makes just three bounded read requests', async t=>{
  const a=await pair(t,'primary');
  const o=new Observer(config(a));
  const p=o.observe();
  assert.equal(o.observe(),p);
  const r=await p;
  assert.equal(r.state,'observed');
  assert.equal(r.independentlyVerified,false);
  assert.equal(r.degraded,false);
  assert.equal(r.selected.label,'primary');
  assert.deepEqual(a.calls.sort(),['GET app /v1/status','GET comet /genesis','GET comet /status']);
});

test('configured same-chain fallback, then local fallback, and no implicit endpoints', async t=>{
  const a=await pair(t,'primary'), b=await pair(t,'backup'), c=await pair(t,'local','local-node');
  a.set({live:false});
  const o=new Observer(config(a,b,c));
  let r=await o.observe();
  assert.equal(r.selected.label,'backup');
  assert.equal(r.degraded,true);
  b.set({appGen:ALT});
  r=await o.observe();
  assert.equal(r.selected.kind,'local-node');
  assert.equal(r.independentlyVerified,false);
  c.set({live:false});
  r=await o.observe();
  assert.equal(r.state,'unavailable');
  assert.equal(r.selected,null);
});

test('reject either wrong genesis pin, wrong chain, stale/future and catching-up source', async t=>{
  const a=await pair(t,'primary');
  const o=new Observer(config(a));
  for (const [change,reason] of [
    [{appGen:ALT},'wrong_app_genesis'],
    [{cometGen:{...GEN,app_state:{policy:'other'}}},'wrong_comet_genesis'],
    [{network:'not-talva'},'wrong_comet_chain'],
    [{offset:-120001},'stale_tip'],
    [{offset:120000},'future_block_time'],
    [{catch:true},'node_catching_up'],
    [{appHeight:4},'app_comet_height_disagreement'],
    [{appHeight:0},'below_minimum_height'],
  ]) {
    a.reset(); a.set(change);
    const r=await o.observe();
    assert.equal(r.state,'unavailable');
    assert.equal(r.selected,null);
    assert.equal(r.sources[0].reason,reason);
  }
});

test('valid same-chain replies cannot regress per-process observation or explicit height floor', async t=>{
  const a=await pair(t,'primary');
  const o=new Observer({...config(a),minHeight:8});
  a.set({tip:7,appHeight:7});
  assert.equal((await o.observe()).sources[0].reason,'below_minimum_height');
  a.set({tip:9,appHeight:9});
  assert.equal((await o.observe()).selected.appHeight,9);
  a.set({tip:8,appHeight:8});
  assert.equal((await o.observe()).sources[0].reason,'behind_previous_observation');
});

test('same-height disagreement halts, even with an agreeing local fallback', async t=>{
  const a=await pair(t,'primary'),b=await pair(t,'backup'),c=await pair(t,'local','local-node');
  b.set({pand:ALT});
  const o=new Observer(config(a,b,c));
  const r=await o.observe();
  assert.equal(r.state,'conflict');
  assert.equal(r.selected,null);
  assert.ok(r.sources.every(x=>!('appRoot' in x)));
  b.reset();
  assert.equal((await o.observe()).state,'conflict');
  assert.equal(a.calls.length,3);
});

test('same-height contradiction on a later poll halts even with only one source',async t=>{
  const a=await pair(t,'primary');
  const o=new Observer(config(a));
  assert.equal((await o.observe()).state,'observed');
  a.set({block:ALT});
  assert.equal((await o.observe()).state,'conflict');
});

test('oversized bodies and HTTP redirect are rejected without contacting a redirect target', async t=>{
  const a=await pair(t,'primary');
  let redirects=0;
  const redirect=await listen(t,(_req,res)=>{redirects++;res.end('{}');});
  const o=new Observer(config(a));
  a.set({oversized:true});
  assert.equal((await o.observe()).sources[0].reason,'response_too_large');
  a.set({oversized:false,redirect});
  assert.equal((await o.observe()).state,'unavailable');
  assert.equal(redirects,0);
});

test('observations that expire while a configured pair is responding fail closed', async t=>{
  const a=await pair(t,'primary'), b=await pair(t,'backup');
  b.set({delay:1200});
  const r=await new Observer({...config(a,b),maxAgeMs:1000}).observe();
  assert.equal(r.state,'unavailable');
  assert.ok(r.sources.every(s=>s.reason==='stale_tip'));
});
