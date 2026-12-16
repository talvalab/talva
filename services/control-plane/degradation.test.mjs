import test from 'node:test';
import assert from 'node:assert/strict';
import {degradationSignals} from './degradation.mjs';

const now=Date.UTC(2026,11,16,12);
const iso=ago=>new Date(now-ago).toISOString();
const peer=(n,h=100)=>({label:'Node '+n,state:'observed',appHeight:h,cometHeight:h,blockAt:iso(1000)});
const fleet=(...rows)=>({configured:rows.length,rows,state:'observed',primary:rows[0]&&{label:rows[0].label,state:rows[0].state}});
const check=input=>degradationSignals({now,...input});
const codes=input=>check(input).map(s=>s.code).sort();
const site=(state,other={})=>({site:'market',state,...other});
const blocks=durations=>({state:'observed',toHeight:100,blocks:durations.map((intervalMs,i)=>({
  height:101-durations.length+i,intervalMs
}))});
const steady=(n,interval=1200)=>Array(n).fill(interval);

test('healthy current observations, normal sampling skew and unmonitored surfaces are quiet',()=>{
  assert.deepEqual(check({network:{state:'observed'},nodes:fleet(peer(1,100),peer(2,98)),
    sites:[site('responding',{status:200,ms:599})],host:{cpuPercent:89,memoryFree:5,memoryTotal:100,diskFree:10,diskTotal:100},
    analytics:blocks(steady(16))}),[]);
  assert.deepEqual(check({network:{state:'unpinned'},nodes:{state:'not-configured',configured:0,rows:[]},
    host:{cpuPercent:null,diskFree:null,diskTotal:null},sites:[site('not configured')],analytics:{state:'withheld'}}),[]);
  assert.deepEqual(check({nodes:{...fleet({label:'Node 1',state:'app-only'},{label:'Node 2',state:'unpinned'}),state:'partial'},
    sites:[site('unknown')],analytics:{state:'observed',avgBlockMs:50000}}),[]);
  assert.deepEqual(degradationSignals(),[]);
  assert.deepEqual(degradationSignals(null),[]);
});

test('node failure codes keep their individual sources and avoid duplicate aggregate or application alarms',()=>{
  const states=['unavailable','consensus-unavailable','wrong-app','wrong-consensus','conflict','stale','behind'];
  const rows=states.map((state,i)=>({...peer(i+1),state}));
  const signals=check({network:{state:'unavailable'},nodes:{...fleet(...rows),state:'conflict'}});
  assert.deepEqual(signals.map(x=>[x.code,x.source,x.severity]),[
    ['node-unavailable','Node 1','critical'],['consensus-unavailable','Node 2','critical'],
    ['node-identity','Node 3','critical'],['consensus-identity','Node 4','critical'],
    ['node-conflict','Node 5','critical'],['node-stale','Node 6','critical'],['node-behind','Node 7','warning']
  ]);
  assert.deepEqual(codes({nodes:{...fleet(rows[0]),state:'unavailable'}}),['node-unavailable']);
  assert.deepEqual(codes({network:{state:'wrong-genesis'},nodes:fleet(rows[2])}),['node-identity']);
  assert.deepEqual(codes({network:{state:'inconsistent',feeSuppression:'stale'},nodes:fleet(rows[5])}),['node-stale']);
  assert.deepEqual(codes({network:{state:'inconsistent'},nodes:fleet(rows[4])}),['node-conflict']);
});

test('application and fleet-only observations keep independent stable codes',()=>{
  for(const [state,code] of [['wrong-genesis','application-identity'],['unavailable','application-unavailable'],
    ['inconsistent','application-inconsistent']]){
    const [signal]=check({network:{state},nodes:fleet(peer(1))});
    assert.equal(signal.code,code);
    assert.equal(signal.source,'Application');
    assert.equal(signal.severity,'critical');
  }
  for(const state of ['conflict','unavailable']){
    const [signal]=check({nodes:{state,configured:2,rows:[]}});
    assert.equal(signal.code,'fleet-'+state);
    assert.equal(signal.source,'Fleet');
    assert.deepEqual(check({nodes:{state,configured:0,rows:[]}}),[]);
  }
});

test('endpoint freshness, application drift and cross-peer lag use fresh comparable heights',()=>{
  const onTime={...peer(1),blockAt:iso(30000)};
  const stale={...peer(2,499),blockAt:iso(30001)};
  const future={...peer(3,500),blockAt:iso(-5001)};
  const behind={...peer(4,102),appHeight:105};
  const earlier=peer(5,97);
  const sample={nodes:{...fleet(onTime,stale,future,behind,earlier),state:'height-skew'}};
  assert.deepEqual(check(sample).map(s=>[s.code,s.source]),[
    ['node-stale','Node 2'],['node-behind','Node 4'],['node-lag','Node 5']
  ]);
  assert.deepEqual(codes({nodes:fleet(peer(1,100),peer(2,98),{...peer(3),appHeight:102})}),[]);
  assert.deepEqual(codes({nodes:fleet({...peer(1),state:'unavailable',cometHeight:1000},peer(2))}),['node-unavailable']);
});

test('an active signed pause only explains a matching recognized site 503',()=>{
  const outage=site('unavailable',{status:503}),pause={site:'market',revision:1,paused:true,until:now+60000};
  const planned={sites:[outage],controls:[pause]};
  assert.deepEqual(check(planned),[]);
  assert.deepEqual(check({...planned,now:pause.until-1}),[]);
  assert.deepEqual(codes({...planned,now:pause.until}),['site-unavailable']);
  for(const controls of [[],null,[{...pause,site:'docs'}],[{...pause,paused:false}],
    [{...pause,until:now+3600001}],[{...pause,until:String(pause.until)}],[pause,pause]]){
    assert.deepEqual(codes({sites:[outage],controls}),['site-unavailable']);
  }
  for(const [row,code] of [[site('unreachable'),'site-unreachable'],[site('unrecognized',{status:503}),'site-identity'],
    [site('unexpected'),'site-response'],[site('responding',{status:200}),'site-pause-mismatch']]){
    assert.deepEqual(codes({sites:[row],controls:[pause]}),[code]);
  }
});

test('site latency is local to a successful check and failures take priority',()=>{
  const sites=[site('responding',{ms:600,status:200}),{site:'scan',state:'unreachable',ms:880},
    {site:'wallet',state:'unrecognized',status:200,ms:720},{site:'pay',state:'responding',ms:null},
    {site:'docs',state:'not configured',ms:800}];
  assert.deepEqual(check({sites}).map(({code,source,severity})=>[code,source,severity]),[
    ['site-unreachable','scan','critical'],['site-identity','wallet','critical'],['site-slow','market','warning']
  ]);
});

test('resource diagnostics distinguish single-sample pressure from urgent storage and skip invalid data',()=>{
  const host={observedAt:now,cpuPercent:90,memoryFree:49,memoryTotal:1000,diskFree:50,diskTotal:1000};
  const sample=check({host});
  assert.deepEqual(sample.map(x=>x.code),['host-cpu','host-memory','host-storage']);
  assert.ok(sample.every(x=>x.source==='Host'&&x.severity==='warning'));
  const urgent=check({host:{...host,diskFree:49}});
  assert.equal(urgent[0].severity,'critical');
  assert.equal(urgent[0].code,'host-storage');
  assert.deepEqual(check({host:{...host,observedAt:now-30001}}),[]);
  assert.deepEqual(check({host:{...host,cpuPercent:101,memoryFree:-1,diskFree:null}}),[]);
  assert.deepEqual(check({host:{cpuPercent:'99',diskTotal:0,diskFree:0,memoryFree:null,memoryTotal:100}}),[]);
});

test('slowdown needs a sustained change from baseline or a sustained absolute delay',()=>{
  const trend=blocks([...steady(8,1500),...steady(4,3000)]);
  const sample=check({analytics:trend});
  assert.deepEqual(sample.map(x=>[x.code,x.source,x.severity]),[['block-slowdown','Consensus','warning']]);
  assert.deepEqual(codes({analytics:blocks(steady(5,5000))}),['block-slowdown']);
  // One outlier in the baseline does not dominate the median.
  assert.deepEqual(codes({analytics:blocks([30000,...steady(7),...steady(4,3100)])}),['block-slowdown']);
  for(const durations of [
    [...steady(8),...steady(3,3000)],[...steady(8,1800),...steady(4,3500)],
    [...steady(8,1000),...steady(4,2999)],[...steady(8),15000,1000,5000,6000],
    steady(4,15000),steady(5,4999),[...steady(8),4700,undefined,4200,4600]
  ])assert.deepEqual(check({analytics:blocks(durations)}),[]);
  assert.deepEqual(check({analytics:{...trend,state:'withheld'}}),[]);
  assert.deepEqual(check({analytics:{...trend,toHeight:101}}),[]);
  trend.blocks[6].height++;
  assert.deepEqual(check({analytics:trend}),[]);
  const old=blocks(steady(5,5000));
  old.blocks.at(-1).time=iso(30001);
  assert.deepEqual(check({analytics:old}),[]);
});

test('projection is deterministic, bounded, sanitized and keeps no previous failures',()=>{
  const secret='SENSITIVE_UNTRUSTED_CONTENT';
  const endpoint={label:'Node 1',state:'unavailable',reason:secret,origin:secret,block:secret};
  const sample={nodes:fleet(endpoint,endpoint,{...endpoint,label:secret},{...endpoint,label:'Node 9'}),
    sites:[site('unreachable',{domain:secret}),{site:secret,state:'unreachable'},{site:'__proto__',state:'unexpected'}],
    network:{state:'wrong-genesis',source:secret},host:{cpuPercent:99,platform:secret},analytics:blocks(steady(5,5000))};
  const original=structuredClone(sample);
  const results=check(sample);
  assert.equal(results.length,5);
  assert.ok(!JSON.stringify(results).includes(secret));
  for(const row of results){
    assert.deepEqual(Object.keys(row).sort(),['code','detail','severity','source','title']);
    assert.ok(/^[a-z]+(?:-[a-z]+)*$/.test(row.code));
  }
  results[0].detail=secret;
  assert.ok(!JSON.stringify(check(sample)).includes(secret));
  assert.deepEqual(sample,original);
  assert.deepEqual(check({}),[]);
});
