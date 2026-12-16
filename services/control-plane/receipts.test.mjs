import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {receiptWindow} from './receipts.mjs';

const chain='talva-devnet-1', secret='DO_NOT_RETURN_TO_BROWSER';
const hex=i=>i.toString(16).padStart(64,'0');
const genesis=hex(3000),checkpoint={height:40,stateRoot:hex(4000)};
const contract='0x'+'a'.repeat(40);
const value='1500000000000000001';

function sample(i,height,kind='transfer',status='success'){
  const to=kind==='evm-call'?contract:['transfer','delegate','undelegate'].includes(kind)?hex(5000):'';
  return {txId:hex(i),sender:hex(5001),to,kind,status,height,
    value:['register','claim','withdraw'].includes(kind)?'0':value,fee:'29',
    payer:secret,publicKey:secret,output:secret,logs:[secret],wire:secret};
}

async function setup(t,items=[
  sample(1,8),sample(6,40,'evm-call','reverted'),sample(2,40),sample(3,9,'evm-create','reverted'),
  sample(4,37,'register'),sample(5,39,'evm-call'),sample(7,40,'delegate')
]){
  const index=Object.fromEntries(items.map(r=>[r.txId,r]));
  const count=BigInt(items.length),burn=String(count*2n);
  const status={network:chain,chainId:771811,genesis,...checkpoint,burned:burn,supply:String(10n**27n-count*2n),
    pools:{companyFees:burn,ecosystemFees:burn},fees:{company:burn,ecosystem:burn,rewards:String(count*23n),burn}};
  const requests=[],faults={};
  const server=createServer((req,res)=>{
    requests.push([req.method,req.url]);
    if(faults.handler?.(req,res))return;
    if(req.url==='/v1/status')return res.end(JSON.stringify(status));
    if(req.url==='/v1/receipts'){
      faults.onRead?.();
      return res.end(JSON.stringify(index));
    }
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  const port=server.address().port;
  return {index,status,requests,faults,port,run:()=>receiptWindow(chain,port,genesis,checkpoint)};
}

function withheld(result){
  assert.equal(result.state,'withheld');
  assert.equal(result.independentlyVerified,false);
  assert.deepEqual(result.rows,[]);
  assert.deepEqual(Object.keys(result).sort(),['independentlyVerified','rows','source','state']);
  assert.ok(!JSON.stringify(result).includes(secret));
}

test('public fields only for direct transfers and reverted calls or deployments on explicit read',async t=>{
  const f=await setup(t);
  assert.deepEqual(f.requests,[]);
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.equal(a.independentlyVerified,false);
  assert.equal(a.fromHeight,9);
  assert.equal(a.height,40);
  assert.equal(a.total,3);
  assert.equal(a.truncated,false);
  assert.deepEqual(a.rows,[
    {id:hex(2),sender:hex(5001),to:hex(5000),value,fee:'29',status:'success',kind:'transfer',height:40},
    {id:hex(6),sender:hex(5001),to:contract,value,fee:'29',status:'reverted',kind:'evm-call',height:40},
    {id:hex(3),sender:hex(5001),to:'',value,fee:'29',status:'reverted',kind:'evm-create',height:9}
  ]);
  for(const k of [secret,'publicKey','wire','logs','127.0.0.1',genesis,checkpoint.stateRoot]){
    assert.ok(!JSON.stringify(a).includes(k),k);
  }
  assert.deepEqual(f.requests,[['GET','/v1/status'],['GET','/v1/receipts'],['GET','/v1/status']]);
  delete f.index[hex(3)];
  withheld(await f.run());
});

test('bounded output sorted by height and ID with deterministic truncation',async t=>{
  const items=Array.from({length:128},(_,i)=>sample(128-i,40-Math.floor(i/16)));
  const f=await setup(t,items);
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.equal(a.rows.length,100);
  assert.equal(a.total,128);
  assert.equal(a.truncated,true);
  assert.equal(a.rows[0].id,hex(113));
  assert.equal(a.rows[15].id,hex(128));
  assert.equal(a.rows[16].id,hex(97));
  assert.equal(a.rows.at(-1).height,34);
});

test('an empty, fee-free index is distinguishable from withheld activity',async t=>{
  const f=await setup(t,[]);
  const a=await f.run();
  assert.equal(a.state,'observed');
  assert.deepEqual(a.rows,[]);
  assert.equal(a.total,0);
  f.status.fees.rewards='1';
  withheld(await f.run());
});

test('disabled pins, wrong chain, invalid ports and invalid checkpoint stop before contacting RPC',async t=>{
  const f=await setup(t);
  for(const params of [
    [chain,f.port,null],[chain,f.port,hex(0)],[chain,f.port,'A'.repeat(64)],['other',f.port,genesis],
    [chain,'127.0.0.1',genesis],[chain,80,genesis],[chain,65536,genesis],[chain,f.port,genesis,{height:1}]
  ])withheld(await receiptWindow(...params));
  assert.deepEqual(f.requests,[]);
  f.status.genesis=hex(1000);
  withheld(await f.run());
  assert.deepEqual(f.requests,[['GET','/v1/status']]);
});

test('earlier heads, same-height conflicts, moving data and inconsistent fee or supply figures fail closed',async t=>{
  const f=await setup(t);
  const start=structuredClone(f.status);
  for(const change of [
    {height:39},{stateRoot:hex(55)},{supply:'10'},{chainId:1},{network:'other'},{pools:{}},
    {fees:{...start.fees,rewards:'0'}},{pools:{...start.pools,ecosystemFees:'1'}}
  ]){
    Object.assign(f.status,start,change);
    withheld(await f.run());
  }
  for(const change of [
    {height:41},{genesis:hex(9000)},{stateRoot:hex(55)},{fees:{...start.fees,company:'1'}}
  ]){
    Object.assign(f.status,start);
    f.faults.onRead=()=>Object.assign(f.status,change);
    withheld(await f.run());
  }
});

test('invalid IDs, destinations, fields and hidden invalid records suppress the full window',async t=>{
  const f=await setup(t);
  for(const changes of [
    {to:secret},{sender:secret},{kind:'<script>'},{status:'reverted'},{txId:hex(6)},
    {height:41},{height:0},{height:39.5},{value:'1.0'},{value:'-1'},{value:'0'},
    {value:'1'.repeat(42)},{fee:'029'},{fee:'0'},{fee:'19'}
  ]){
    f.index[hex(2)]={...sample(2,40),...changes};
    withheld(await f.run());
  }
  f.index[hex(2)]=sample(2,40);
  f.index[hex(1)].sender=secret;
  withheld(await f.run());
  f.index[hex(1)]=sample(1,8);
  f.index[hex(6)].to='0x'+'A'.repeat(40);
  withheld(await f.run());
  const crowded=await setup(t,Array.from({length:17},(_,i)=>sample(i+1,40)));
  withheld(await crowded.run());
});

test('redirects, upstream errors and oversized indexes cannot expose partial data',async t=>{
  const f=await setup(t);
  for(const bad of [
    res=>{res.writeHead(302,{location:'/redirect'});res.end()},
    res=>{res.writeHead(500);res.end(secret)},
    res=>{res.end(JSON.stringify({error:secret}))},
    res=>{res.write(' '.repeat(513*1024));res.end(JSON.stringify(f.index))}
  ]){
    f.faults.handler=(req,res)=>{
      if(req.url!=='/v1/receipts')return false;
      bad(res);return true;
    };
    f.requests.length=0;
    withheld(await f.run());
    assert.deepEqual(f.requests,[['GET','/v1/status'],['GET','/v1/receipts']]);
  }
});
