import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {cometGenesisPin} from '../network-observer/observer.mjs';
import {createFleet,withheldFees} from './fleet.mjs';
import {overview} from './network.mjs';
import {chainAnalytics} from './analytics.mjs';

const cap=10n**27n,chain='talva-devnet-1';
const digest=i=>i.toString(16).padStart(64,'0');
const sensitive='PRIVATE_DATA_MUST_NEVER_LEAVE_RPC';
const quantity='250000000000000001';
async function serve(t,handler){
  const server=createServer(handler);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  return server.address().port;
}

async function fixture(t,{height=40,empty=false}={}){
  const start=Date.now()-height*1000;
  const at=h=>new Date(start+1000*h).toISOString();
  const make=(id,h,kind,value,status='success')=>[digest(id),{
    txId:digest(id),height:h,kind,value,status,fee:'21',sender:digest(9000),to:digest(9001),logs:[sensitive]
  }];
  const receipts=Object.fromEntries(empty?[]:[
    make(501,3,'transfer','5000'),make(502,12,'transfer',quantity),
    make(503,14,'evm-call','300','reverted'),make(504,40,'evm-create','900')
  ]);
  const burn=empty?'0':'8';
  const status={network:chain,chainId:771811,height,stateRoot:digest(2000+height),genesis:digest(4000),
    supply:String(cap-BigInt(burn)),burned:burn,distributed:'6',entitled:'19',unearned:'4',
    fees:{company:burn,ecosystem:burn,burn,rewards:empty?'0':'60'},
    pools:{security:String(cap/2n-6n),companyFees:burn,ecosystemFees:burn,private:sensitive},extra:sensitive};
  const genesis={chain_id:chain,app_state:{secret:sensitive}};
  const validators=[1,2,3,4].map(i=>({id:digest(6000+i),bond:'1000000000000000000000',power:1000,consensusKey:sensitive}));
  const requests=[];
  const faults={};
  const meta=h=>({block_id:{hash:digest(h).toUpperCase()},num_txs:String(Object.values(receipts).filter(r=>r.height===h).length),
    header:{height:String(h),time:at(h),chain_id:chain,app_hash:digest(2000+h-1),
      last_block_id:{hash:h===1?'':digest(h-1).toUpperCase()},proposer_address:sensitive}});
  const blocks=Array.from({length:height},(_,i)=>meta(i+1));
  const handler=kind=>(req,res)=>{
    requests.push([kind,req.method,req.url]);
    const reply=value=>res.end(JSON.stringify(value));
    if(faults[kind]?.(req,res))return;
    if(kind==='app'){
      if(req.url==='/v1/receipts')return reply(receipts);
      if(req.url==='/v1/status')return reply(status);
      if(req.url==='/v1/validators')return reply(validators);
    }else{
      if(req.url==='/genesis')return reply({result:{genesis}});
      if(req.url==='/status')return reply({result:{node_info:{network:chain},sync_info:{
        latest_block_height:String(height),latest_block_hash:digest(height),latest_block_time:at(height),catching_up:false}}});
      const m=/^\/blockchain\?minHeight=(\d+)&maxHeight=(\d+)$/.exec(req.url);
      if(m)return reply({result:{last_height:String(height),block_metas:blocks.slice(Number(m[1])-1,Number(m[2])).reverse()}});
    }
    res.writeHead(404);res.end();
  };
  const rpcPort=await serve(t,handler('app')),cometPort=await serve(t,handler('comet'));
  const options={rpcPort,chainId:chain,expectedGenesis:status.genesis,cometGenesis:cometGenesisPin(genesis),
    fleetPorts:rpcPort+':'+cometPort};
  const nodes=await createFleet(options.fleetPorts,{primaryPort:rpcPort,chain,app:options.expectedGenesis,comet:options.cometGenesis})();
  const n=withheldFees(await overview(chain,rpcPort,options.expectedGenesis),nodes);
  assert.equal(nodes.state,'observed');
  assert.equal(n.snapshotStable,true);
  requests.length=0;
  return {options,n,nodes,blocks,receipts,status,requests,faults,genesis,run:()=>chainAnalytics(n,nodes,options)};
}

function withheld(v){
  assert.equal(v.state,'withheld');
  assert.equal(v.independentlyVerified,false);
  assert.equal(v.tokenomics,null);
  assert.deepEqual(v.blocks,[]);
  assert.deepEqual(Object.keys(v).sort(),['blocks','independentlyVerified','source','state','tokenomics']);
  assert.ok(!JSON.stringify(v).includes(sensitive));
}
function noVolumes(v){
  assert.equal(v.state,'observed');
  assert.equal(v.transactions,3);
  for(const k of ['success','reverted','transferAtlv','feesAtlv'])assert.equal(v[k],null);
  for(const b of v.blocks){assert.equal(b.transferAtlv,null);assert.equal(b.feesAtlv,null)}
}

test('32 chronological blocks use a predecessor interval and two metadata requests, with no wires or account queries',async t=>{
  const f=await fixture(t);
  f.n.pools.private=sensitive;
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.equal(a.independentlyVerified,false);
  assert.equal(a.fromHeight,9);
  assert.equal(a.toHeight,40);
  assert.equal(a.blocks.length,32);
  assert.equal(a.avgBlockMs,1000);
  assert.equal(a.tps,3/32);
  assert.equal(a.transactions,3);
  assert.equal(a.success,2);
  assert.equal(a.reverted,1);
  assert.equal(a.transferAtlv,quantity);
  assert.equal(a.feesAtlv,'63');
  assert.deepEqual(a.blocks[3],{height:12,time:f.blocks[11].header.time,transactions:1,intervalMs:1000,
    transferAtlv:quantity,feesAtlv:'21'});
  assert.equal(a.blocks[5].transferAtlv,'0');
  assert.equal(a.blocks[5].feesAtlv,'21');
  assert.deepEqual(a.tokenomics,{supply:String(cap-8n),burned:'8',pools:{security:String(cap/2n-6n),
    companyFees:'8',ecosystemFees:'8'},entitled:'19',distributed:'6',unearned:'4',pending:'9',
    bonded:'4000000000000000000000',registeredPower:4000,validatorCount:4});
  assert.deepEqual(f.requests,[
    ['comet','GET','/genesis'],['comet','GET','/blockchain?minHeight=8&maxHeight=27'],
    ['comet','GET','/blockchain?minHeight=28&maxHeight=40'],['app','GET','/v1/receipts'],['app','GET','/v1/status']
  ]);
  const json=JSON.stringify(a);
  for(const text of [sensitive,'127.0.0.1',digest(502),digest(9000),digest(6001),f.options.expectedGenesis,
    'signature','publicKey','sender','payer','stateRoot','consensusKey','logs'])assert.ok(!json.includes(text),text);
});

test('one empty genesis block has no rate or receipt request',async t=>{
  const f=await fixture(t,{height:1,empty:true});
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.equal(a.transactions,0);
  assert.equal(a.tps,null);
  assert.equal(a.avgBlockMs,null);
  assert.equal(a.blocks[0].intervalMs,null);
  assert.equal(a.transferAtlv,'0');
  assert.equal(a.feesAtlv,'0');
  assert.ok(f.requests.every(([, ,path])=>path!=='/v1/receipts'));
});

test('configuration, pins, primary and fleet disagreements suppress all requests',async t=>{
  const f=await fixture(t);
  for(const mutate of [
    ({options:o})=>{o.expectedGenesis=null},({options:o})=>{o.expectedGenesis=digest(0)},
    ({options:o})=>{o.cometGenesis=null},({options:o})=>{o.chainId='other'},
    ({options:o})=>{o.fleetPorts='127.0.0.1:18545'},({options:o})=>{o.rpcPort='80/secret'},
    ({n})=>{n.state='inconsistent'},({n})=>{n.genesis=digest(666)},
    ({nodes})=>{nodes.state='conflict'},({nodes})=>{nodes.primary.state='app-only'},
    ({nodes})=>{nodes.rows[0].appRoot=digest(666)},({nodes})=>{nodes.rows[0].cometHeight=33},
    ({nodes})=>{nodes.rows[0].blockAt=new Date(Date.now()-45000).toISOString()}
  ]){
    const inputs=structuredClone({n:f.n,nodes:f.nodes,options:f.options});
    mutate(inputs);
    withheld(await chainAnalytics(inputs.n,inputs.nodes,inputs.options));
  }
  assert.equal(f.requests.length,0);
  f.genesis.app_state.secret='replacement';
  withheld(await f.run());
  assert.deepEqual(f.requests,[['comet','GET','/genesis']]);
});

test('gap, fork, reordered time, foreign chain, wrong tip and invalid counts fail closed',async t=>{
  const f=await fixture(t);
  const original=structuredClone(f.blocks);
  for(const mutate of [
    b=>{b[26].header.height='26'},b=>{b[27].header.last_block_id.hash=digest(699)},
    b=>{b[16].header.time=b[15].header.time},b=>{b[16].header.time='2026-02-30T00:00:00Z'},
    b=>{b[16].header.chain_id='other'},b=>{b[39].block_id.hash=digest(701)},
    b=>{b[14].block_id.hash=b[13].block_id.hash;b[15].header.last_block_id.hash=b[13].block_id.hash},
    b=>{b[39].header.time=new Date(Date.now()-250).toISOString()},
    b=>{b[35].num_txs='17'},b=>{b[35].num_txs='01'},b=>{b[35].num_txs=1},b=>{b.pop()}
  ]){
    f.blocks.splice(0,f.blocks.length,...structuredClone(original));
    mutate(f.blocks);
    withheld(await f.run());
  }
});

test('incomplete, malformed, oversized or unavailable receipts leave explicit unknowns',async t=>{
  const f=await fixture(t);
  const original=structuredClone(f.receipts);
  for(const mutate of [
    r=>{delete r[digest(502)]},r=>{r[digest(503)].height=12},r=>{r[digest(504)].fee='19'},
    r=>{r[digest(502)].fee='19';r[digest(503)].fee='23'},
    r=>{r[digest(504)].txId=digest(502)},r=>{r[digest(502)].value='3e20'},
    r=>{r[digest(502)].kind='unknown'},r=>{r[digest(502)].status='reverted'},
    r=>{r[digest(502)].height=41},r=>{r[digest(503)].logs=['x'.repeat(513*1024)]}
  ]){
    Object.assign(f.receipts,structuredClone(original));
    mutate(f.receipts);
    noVolumes(await f.run());
  }
  f.faults.app=(req,res)=>{
    if(req.url!=='/v1/receipts')return false;
    res.writeHead(503);res.end(sensitive);return true;
  };
  noVolumes(await f.run());
});

test('wrong application pin, changed state, inconsistent rewards or exaggerated staking cannot pass',async t=>{
  const f=await fixture(t);
  const status=structuredClone(f.status);
  for(const change of [{genesis:digest(99)},{stateRoot:digest(99)},{height:39},{height:43},{supply:'0'},
    {entitled:'9'},{distributed:'7'},{unearned:'-1'},{pools:{security:'0'}}]){
    Object.assign(f.status,status,change);
    withheld(await f.run());
  }
  Object.assign(f.status,status);
  f.n.validators.rows[0].power++;
  withheld(await f.run());
  f.n.validators.rows[0].power--;
  f.n.validators.rows[0].id=f.n.validators.rows[1].id;
  withheld(await f.run());
});

test('a newer ending status and unstable validator snapshot cannot backfill older fields',async t=>{
  const f=await fixture(t);
  Object.assign(f.status,{height:41,stateRoot:digest(2041),entitled:'123'});
  f.n.snapshotStable=false;
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.equal(a.transferAtlv,quantity);
  for(const k of ['pending','entitled','distributed','unearned','bonded','validatorCount','registeredPower']){
    assert.equal(a.tokenomics[k],null);
  }
});

test('header after the application snapshot must refer to the observed state root',async t=>{
  const f=await fixture(t,{height:41});
  f.n.height=40;
  f.n.stateRoot=digest(2040);
  assert.equal((await f.run()).state,'observed');
  f.blocks[40].header.app_hash=digest(666);
  withheld(await f.run());
});

test('no redirects, RPC error leakage, compressed replies or oversized bodies',async t=>{
  const f=await fixture(t);
  for(const fault of [
    res=>{res.writeHead(302,{location:'/other'});res.end()},
    res=>{res.end(JSON.stringify({error:sensitive,result:{genesis:f.genesis}}))},
    res=>{res.writeHead(200,{'content-encoding':'gzip'});res.end('{}')},
    res=>{res.write(' '.repeat(260*1024));res.end('{}')},
    res=>{res.end(Buffer.from([0xff]))}
  ]){
    f.faults.comet=(_req,res)=>{fault(res);return true};
    f.requests.length=0;
    withheld(await f.run());
    assert.deepEqual(f.requests,[['comet','GET','/genesis']]);
  }
});
