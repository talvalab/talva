import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {address} from '../../packages/sdk/index.ts';
import {newJob} from '../../apps/site/split/work.mjs';
import {options,claim,audit} from '../../scripts/work-round.mjs';

const genesis='a'.repeat(64),salt='b'.repeat(64);
const addresses=['1','2','3'].map(v=>address(v.repeat(64)));
const {job,commitment}=await newJob(genesis,salt,'9',8,addresses);
const proofs=[[112],[165,256],[17,110,406]];
const reports=addresses.map((address,i)=>({commitment,address,nonces:proofs[i]}));
const env={TALVA_GENESIS:genesis};

test('work round requires explicit disposable mode or read-only status, with a trusted local pin',()=>{
  for(const args of [[],['--run'],['--status','--disposable'],['--disposable','--keys']])
    assert.throws(()=>options(args,env),/Choose/);
  for(const value of [undefined,'','..',genesis.toUpperCase(),genesis+'0'])
    assert.throws(()=>options(['--disposable'],{TALVA_GENESIS:value}),/TALVA_GENESIS/);
  const opts=options(['--disposable'],env);
  assert.equal(opts.status,false);
  assert.deepEqual(opts.urls,[18545,18555,18565,18575].map(p=>'http://127.0.0.1:'+p));
  assert.ok(options(['--status'],env).status);
});

test('all four endpoints stay on loopback with the same offset',()=>{
  const rpc='http://127.0.0.1:19145';
  const fromRPC=options(['--status'],{...env,TALVA_RPC:rpc});
  assert.deepEqual(fromRPC,options(['--status'],{...env,TALVA_DEVNET_OFFSET:'600'}));
  assert.equal(fromRPC.urls.at(-1),'http://127.0.0.1:19175');
  assert.throws(()=>options(['--status'],{...env,TALVA_RPC:rpc,TALVA_DEVNET_OFFSET:'0'}),/disagree/);
  for(const offset of ['',-1,'0600','1e2',30001])
    assert.throws(()=>options(['--status'],{...env,TALVA_DEVNET_OFFSET:String(offset)}));
  for(const bad of ['https://example.com','http://localhost:19145',rpc+'/v1','http://127.0.0.1:18000',
    'http://evil@127.0.0.1:19145','http://127.0.0.1:65535'])
    assert.throws(()=>options(['--status'],{...env,TALVA_RPC:bad}));
});

test('one genesis cannot start another search or payout after interrupted setup',()=>{
  const base=mkdtempSync(join(tmpdir(),'talva-work-'));
  try{
    assert.throws(()=>claim(base,'../elsewhere'),/genesis/);
    claim(base,genesis);
    assert.throws(()=>claim(base,genesis),/already has a work round/);
    claim(base,salt);
    assert.throws(()=>claim(base,salt),/already has a work round/);
  }finally{
    rmdirSync(join(base,genesis));
    rmdirSync(join(base,salt));
    rmdirSync(base);
  }
});

test('the work coordinator matches every original report and pays an exact 9 TLV',async()=>{
  const result=await audit(genesis,commitment,{job,proofs},reports);
  assert.deepEqual(result.checked,addresses.map((address,i)=>({address,matched:i+1,accepted:i+1})));
  assert.deepEqual(result.plan.recipients.map(r=>r.atlv),['1500000000000000000','3000000000000000000','4500000000000000000']);
  assert.equal(result.plan.totalAtlv,'9000000000000000000');
  assert.equal(result.text,JSON.stringify({job,proofs}));
});

test('the work coordinator refuses mismatched, incomplete or out-of-bounds reports',async()=>{
  const verify=(rs,data={job,proofs})=>audit(genesis,commitment,data,rs);
  await assert.rejects(verify(reports.slice(0,2)),/worker count/);
  await assert.rejects(verify([...reports].reverse()),/Unexpected worker/);
  await assert.rejects(verify(reports,{job:{...job,genesis:salt},proofs}),/Wrong network/);
  await assert.rejects(verify(reports,{job:{...job,bits:9},proofs}),/terms/);
  await assert.rejects(verify(reports,{job,proofs:[[112],[165],[17,110,406]]}),/valid share is missing/);
  for(const report of [
    {...reports[2],nonces:[17,110]}, {...reports[2],nonces:[17,17]}, {...reports[2],nonces:[17,7500]},
    {...reports[2],nonces:[406,110,17]}, {...reports[2],commitment:salt}, {...reports[2],address:addresses[0]}
  ])await assert.rejects(verify([reports[0],reports[1],report]));
});
