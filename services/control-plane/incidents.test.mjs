import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {createIncidents,scheduleSampling} from './incidents.mjs';

function fixture(){
  let now=1800000000000;
  return {...createIncidents(()=>now),step:ms=>{now+=ms},now:()=>now};
}
test('bounded console refusals aggregate by minute and fixed reason without caller data',()=>{
  const f=fixture();
  f.block('outside-user-input');
  f.block('login');f.step(1000);f.block('login');f.block('login');f.block('session');f.block('limit');
  const view=f.snapshot();
  assert.equal(view.security.total,5);
  assert.equal(view.security.rows.length,3);
  assert.equal(view.security.rows.find(r=>r.code==='login').severity,'warning');
  assert.equal(view.security.rows.find(r=>r.code==='session').severity,'notice');
  assert.equal(view.security.rows.find(r=>r.code==='limit').severity,'warning');
  assert.equal(view.service.active.length,0);
  assert(!JSON.stringify(view).includes('outside-user-input'));
  f.step(300000);
  assert.equal(f.snapshot().security.recent,0);
  assert.equal(f.snapshot().security.total,5);
  f.step(55*60000);
  assert.equal(f.snapshot().security.total,0);
  for(let i=0;i<120;i++){f.step(60000);f.block('approval')}
  assert.equal(f.snapshot().security.rows.length,60);
  f.step(-1);assert.equal(f.snapshot().security.total,0);
});
test('degradation joins repeated samples and records a recovery instead of an attack',()=>{
  const f=fixture();
  const read=state=>f.observe({sites:[{site:'wallet',state,ms:1}]});
  read('unreachable');f.step(30000);read('unreachable');
  const open=f.snapshot();
  assert.equal(open.service.active.length,1);
  assert.equal(open.service.active[0].observations,2);
  assert.equal(open.security.total,0);
  f.step(30000);read('responding');
  const {active,history}=f.snapshot().service;
  assert.equal(active.length,0);assert.equal(history.length,1);
  assert.equal(history[0].endedAt-history[0].firstAt,60000);
  assert.equal(history[0].state,'recovered');
  f.step(3600100);assert.equal(f.snapshot().service.history.length,0);
});
test('planned pauses, missing coverage and sampling gaps cannot manufacture recovery',()=>{
  const f=fixture();
  const sites=[{site:'market',state:'unavailable',status:503}];
  const controls=[{site:'market',paused:true,until:f.now()+60000}];
  f.observe({sites,controls});assert.equal(f.snapshot().service.active.length,0);
  f.observe({sites});f.observe({sites,controls});
  assert.equal(f.snapshot().service.history[0].state,'planned');
  f.observe({sites});f.observe({sites:[]});
  assert.equal(f.snapshot().service.history[0].state,'unknown');
  f.observe({sites});f.step(91000);f.observe({sites:[{site:'market',state:'responding'}]});
  assert.equal(f.snapshot().service.history[0].state,'unknown');
  assert.equal(f.snapshot().gaps,1);
  f.observe({host:{cpuPercent:92}});f.observe({host:{cpuPercent:null}});
  assert.equal(f.snapshot().service.history[0].state,'unknown');
});
test('per-service history remains bounded and idle polls preserve pending application observations',()=>{
  const f=fixture();
  f.observe({network:{state:'unavailable'}});
  f.step(30000);f.observe({});
  assert.equal(f.snapshot().service.active[0].source,'Application');
  f.step(65000);f.observe({});
  assert.equal(f.snapshot().service.history[0].state,'unknown');
  for(let i=0;i<160;i++){f.observe({host:{cpuPercent:99}});f.observe({host:{cpuPercent:10}})}
  assert.equal(f.snapshot().service.history.length,120);
  assert.equal(f.snapshot().service.discarded,41);
});
test('incomplete comparisons and old data cannot certify recovery',()=>{
  const f=fixture();
  const peer=(i,h)=>({label:'Node '+i,state:'observed',cometHeight:h,appHeight:h,blockAt:new Date(f.now()).toISOString()});
  const nodes=(...rows)=>({rows,configured:2,state:'partial'});
  const sites=ms=>[{site:'wallet',state:'responding',ms}];
  const window=ms=>({state:'observed',toHeight:5,blocks:Array.from({length:5},(_,i)=>({
    height:i+1,intervalMs:ms,time:new Date(f.now()-(4-i)*ms).toISOString()
  }))});
  f.observe({nodes:nodes(peer(1,20),peer(2,24)),host:{cpuPercent:99},sites:sites(650),analytics:window(5000)});
  assert.equal(f.snapshot().service.active.length,4);
  f.step(35000);
  f.observe({nodes:nodes(peer(1,21)),host:{cpuPercent:20,observedAt:f.now()-34000},sites:sites(null),
    analytics:{state:'observed',blocks:[]}});
  assert.deepEqual(f.snapshot().service.history.map(r=>r.state),Array(4).fill('unknown'));
  f.observe({nodes:nodes(peer(1,22),peer(2,26)),host:{cpuPercent:98},sites:sites(680),analytics:window(5100)});
  f.step(1000);
  f.observe({nodes:nodes(peer(1,26),peer(2,27)),host:{cpuPercent:20},sites:sites(90),analytics:window(1300)});
  assert.deepEqual(f.snapshot().service.history.slice(0,4).map(r=>r.state),Array(4).fill('recovered'));
});

test('sampler avoids overlap and discards in-flight results on shutdown',async()=>{
  const server=new EventEmitter();
  let read=0,observed=0,complete;
  scheduleSampling(server,()=>new Promise(done=>{read++;complete=done}),()=>observed++,{delay:4});
  server.emit('listening');await sleep(15);
  assert.equal(read,1);server.emit('close');complete({});await sleep(15);
  assert.equal(read,1);assert.equal(observed,0);
});
