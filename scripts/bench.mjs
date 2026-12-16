import { cpus, totalmem, platform } from 'node:os';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { Devnet, devKey, parseTLV } from '../packages/sdk/index.ts';

const N = Number(process.env.TALVA_SAMPLE_COUNT ?? 10);
assert(Number.isInteger(N) && N >= 1 && N <= 25,'Use 1–25 sequential development samples');
const origin=process.env.TALVA_RPC ?? 'http://127.0.0.1:18545';
const c=await Devnet.connect(origin), witness=await Devnet.connect('http://127.0.0.1:18555',c.genesis);
assert.notEqual(c.base,witness.base,'Witness must be a different validator process');
const a=devKey(), b=devKey();
for(const k of [a,b]) assert.equal((await c.sendDev(k,{kind:'register'})).status,'success');
const value=parseTLV('0.001'), results=[];
for(let i=0;i<N;i++){
  const start=performance.now();
  const r=await c.sendDev(a,{kind:'transfer',to:b.id,value});
  const w=await witness.wait(r.txId);
  assert.equal(r.status,'success'); assert.equal(w.status,'success'); assert.equal(r.height,w.height);
  results.push({txId:r.txId,height:r.height,ms:Math.round(performance.now()-start)});
}
const sorted=results.map(r=>r.ms).sort((a,b)=>a-b);
const q=p=>sorted[Math.ceil(p*sorted.length)-1];
console.log(JSON.stringify({
  network:'talva-devnet-1',genesis:c.genesis, samples:N, timestamp:new Date().toISOString(),
  workload:'sequential native transfers; includes transaction preparation, actual ML-DSA signing, execution and receipt on two local RPCs',
  verification:'Two cohosted RPC observations, not an independent light-client signature proof',
  geography:'single host; not WAN', classifier:'local developer measurement, not throughput or an SLA',
  node:process.version, os:platform(), logical_cpus:cpus().length,memory_bytes:totalmem(),
  p50_ms:q(.5),p95_ms:q(.95),p99_ms:q(.99),records:results
},null,2));
