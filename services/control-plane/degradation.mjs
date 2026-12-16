// Pure projection of one owner-console sample. The caller owns incident
// history. No event here identifies a cause, an attacker or a network outage.
import {sites as inventory} from '../../apps/site/sites.mjs';

const siteNames=Object.keys(inventory);
const labels=Array.from({length:8},(_,i)=>'Node '+(i+1));
const rows=value=>Array.isArray(value)?value.slice(0,8):[];
const nonnegative=x=>Number.isSafeInteger(x)&&x>=0;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const freshMs=30000;

function age(time,now){
  if(!nonnegative(now)||typeof time!=='string'||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(time))return null;
  const parsed=Date.parse(time);
  if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,19)!==time.slice(0,19))return null;
  return now-parsed;
}

function endpoints(add,network,nodes,now){
  const peers=[];
  let conflict=false,failed=false,primaryIssue;
  // Match the fleet monitor's 30 second freshness and two-block tolerance.
  // Small differences are normal while separate loopback requests complete.
  for(const row of rows(nodes?.rows)){
    const name=row?.label;
    if(!labels.includes(name))continue;
    if(nodes?.primary?.label===name)primaryIssue=row.state;
    switch(row.state){
      case 'unavailable':
        failed=true;
        add('node-unavailable',name,'critical','Application check failed',
          'The configured application endpoint did not return a usable response.');
        break;
      case 'consensus-unavailable':
        add('consensus-unavailable',name,'critical','Consensus check failed',
          'The application responded but its consensus endpoint did not return usable data.');
        break;
      case 'wrong-app':
        add('node-identity',name,'critical','Application identity mismatch',
          'The reported network or application genesis differs from the configured identity.');
        break;
      case 'wrong-consensus':
        add('consensus-identity',name,'critical','Consensus identity mismatch',
          'The reported consensus network or genesis differs from the configured identity.');
        break;
      case 'conflict':
        conflict=true;
        add('node-conflict',name,'critical','Conflicting node observations',
          'The configured nodes disagree on a state root or block at the same height.');
        break;
      case 'stale':
        stale(add,name);
        break;
      case 'behind':
        catchingUp(add,name);
        break;
      case 'observed':{
        const elapsed=age(row.blockAt,now);
        if(elapsed!==null&&elapsed>freshMs){stale(add,name);break}
        if(elapsed!==null&&elapsed< -5000)break;
        if(positive(row.appHeight)&&positive(row.cometHeight)&&Math.abs(row.cometHeight-row.appHeight)>2){
          catchingUp(add,name);
        }else if(positive(row.cometHeight)){
          peers.push(row);
        }
        break;
      }
      // An unpinned or app-only observation has no consensus freshness claim.
    }
  }
  const highest=Math.max(0,...peers.map(row=>row.cometHeight));
  for(const row of peers){
    if(highest-row.cometHeight>2)add('node-lag',row.label,'warning','Lower consensus height',
      'This endpoint trails another responding consensus endpoint by at least three blocks.');
  }
  // Use an aggregate diagnosis only when there is no individual diagnosis.
  if(positive(nodes?.configured)&&nodes.configured<=8){
    if(!conflict&&nodes.state==='conflict')add('fleet-conflict','Fleet','critical','Node observations disagree',
      'The fleet reported conflicting roots or blocks at the same height.');
    if(!failed&&nodes.state==='unavailable')add('fleet-unavailable','Fleet','critical','Fleet check failed',
      'No configured node returned a usable application observation.');
  }
  if(network?.state==='unavailable'&&primaryIssue!=='unavailable'){
    add('application-unavailable','Application','critical','Primary status unavailable',
      'The primary application check did not return a compatible status.');
  }else if(network?.state==='wrong-genesis'&&primaryIssue!=='wrong-app'){
    add('application-identity','Application','critical','Primary genesis mismatch',
      'The primary application returned a different genesis from the configured pin.');
  }else if(network?.state==='inconsistent'&&!network.feeSuppression&&!conflict&&nodes?.state!=='conflict'){
    add('application-inconsistent','Application','critical','Inconsistent application snapshot',
      'The application snapshot did not agree with a prior observation.');
  }
}

function stale(add,name){
  add('node-stale',name,'critical','Stale consensus tip',
    'The latest reported block is more than 30 seconds old.');
}
function catchingUp(add,name){
  add('node-behind',name,'warning','Node synchronization delayed',
    'The endpoint is catching up or its application and consensus heights differ by more than two blocks.');
}

function listeners(add,sites,controls,now){
  for(const row of rows(sites)){
    const site=row?.site;
    if(!siteNames.includes(site))continue;
    // The caller supplies verified maintenance rows. A pause lasts at most
    // one hour and explains only a recognized HTTP 503 on the same listener.
    const matches=rows(controls).filter(c=>c?.site===site);
    const control=matches[0];
    const paused=matches.length===1&&control.paused===true&&nonnegative(now)&&
      positive(control.until)&&control.until>now&&control.until-now<=3600000;
    switch(row.state){
      case 'unavailable':
        if(!paused||row.status!==503)add('site-unavailable',site,'critical','Site unavailable',
          'The local listener reported unavailable without a matching active maintenance response.');
        break;
      case 'unreachable':
        add('site-unreachable',site,'critical','Site check failed',
          'The local listener check failed or exceeded its deadline.');
        break;
      case 'unrecognized':
        add('site-identity',site,'critical','Unexpected site identity',
          'The listener did not return the expected site identifier.');
        break;
      case 'unexpected':
        add('site-response',site,'warning','Unexpected site response',
          'The identified listener returned an unexpected HTTP status.');
        break;
      case 'responding':
        if(paused)add('site-pause-mismatch',site,'warning','Pause response missing',
          'The local listener responded normally while its maintenance pause was active.');
        // The current HEAD deadline is 900 ms. A single response consuming
        // at least two thirds of that budget warrants a warning, not a trend.
        else if(nonnegative(row.ms)&&row.ms>=600)add('site-slow',site,'warning','Slow site response',
          'The latest successful local site check took at least 600 milliseconds.');
        break;
    }
  }
}

export function currentHost(host,now){
  return !!host&&(host.observedAt===undefined||(nonnegative(host.observedAt)&&nonnegative(now)&&
    now-host.observedAt<=freshMs&&host.observedAt-now<=5000));
}

function resources(add,host,now){
  if(!currentHost(host,now))return;
  const valid=(free,total)=>nonnegative(free)&&positive(total)&&free<=total;
  // CPU and free memory are single host readings. Neither establishes
  // exhaustion. Disk space below 5% is urgent, below 10% is a warning.
  if(Number.isFinite(host.cpuPercent)&&host.cpuPercent>=90&&host.cpuPercent<=100){
    add('host-cpu','Host','warning','High CPU use','The latest host CPU sample reached at least 90%.');
  }
  if(valid(host.memoryFree,host.memoryTotal)&&host.memoryFree/host.memoryTotal<0.05){
    add('host-memory','Host','warning','Low free memory','Less than 5% of host memory is reported free.');
  }
  if(valid(host.diskFree,host.diskTotal)&&host.diskFree/host.diskTotal<0.10){
    const urgent=host.diskFree/host.diskTotal<0.05;
    add('host-storage','Host',urgent?'critical':'warning','Low storage',
      urgent?'Less than 5% of the control volume is available.':'Less than 10% of the control volume is available.');
  }
}

// Only close a comparison alarm after enough fresh endpoints can be compared again.
export function nodeRecovered(code,row,nodes,now){
  const fresh=peer=>{
    const elapsed=age(peer.blockAt,now);
    return peer.state==='observed'&&elapsed!==null&&elapsed>=-5000&&elapsed<=freshMs&&
      positive(peer.cometHeight)&&positive(peer.appHeight)&&Math.abs(peer.cometHeight-peer.appHeight)<=2;
  };
  if(!fresh(row))return false;
  if(code==='node-lag'||code==='node-conflict'){
    const peers=rows(nodes.rows);
    return peers.length>=2&&peers.length===nodes.configured&&peers.every(fresh)&&
      (code!=='node-conflict'||nodes.state==='observed');
  }
  return true;
}

export function intervalsRecovered(analytics,now){
  const blocks=analytics?.blocks;
  if(analytics?.state!=='observed'||!Array.isArray(blocks)||blocks.length<5||blocks.length>32)return false;
  const last=blocks.at(-1),elapsed=age(last?.time,now);
  // A fresh interval below either alert threshold rules out both patterns.
  return last?.height===analytics.toHeight&&positive(last?.height)&&elapsed!==null&&elapsed>=-5000&&
    elapsed<=freshMs&&positive(last.intervalMs)&&last.intervalMs<3000;
}

function intervals(add,analytics,now){
  const blocks=analytics?.blocks;
  if(analytics?.state!=='observed'||!Array.isArray(blocks)||blocks.length<5||blocks.length>32)return;
  const last=blocks.at(-1);
  if(analytics.toHeight!==undefined&&last?.height!==analytics.toHeight)return;
  const elapsed=age(last?.time,now);
  if(elapsed!==null&&(elapsed>freshMs||elapsed< -5000))return;
  const consecutive=count=>{
    const tail=blocks.slice(-count);
    return tail.length===count&&tail.every((b,i)=>positive(b?.height)&&positive(b.intervalMs)&&
      (!i||b.height===tail[i-1].height+1));
  };
  // Five consecutive intervals of at least five seconds identify an
  // extended delay even if the entire window was already slow. Otherwise
  // require four consecutive intervals of at least three seconds AND at
  // least twice the median of the preceding eight intervals. A single
  // long interval, a low TPS or an average alone cannot trigger this.
  if(consecutive(5)&&blocks.slice(-5).every(b=>b.intervalMs>=5000)){
    add('block-slowdown','Consensus','warning','Extended block intervals',
      'Each of the last five observed block intervals lasted at least five seconds.');
  }else if(consecutive(12)){
    const prior=blocks.slice(-12,-4).map(b=>b.intervalMs).sort((a,b)=>a-b);
    const twiceMedian=prior[3]+prior[4];
    if(blocks.slice(-4).every(b=>b.intervalMs>=Math.max(3000,twiceMedian))){
      add('block-slowdown','Consensus','warning','Block intervals increased',
        'The last four intervals each lasted at least three seconds and at least twice the preceding eight-interval median.');
    }
  }
}

export function degradationSignals(sample={}){
  const {network,nodes,host,sites,controls,analytics,now}=sample??{};
  const active=new Map();
  // Only fixed codes, source labels and static text cross the boundary.
  function add(code,source,severity,title,detail){
    active.set(code+'/'+source,{code,source,severity,title,detail});
  }
  endpoints(add,network,nodes,now);
  listeners(add,sites,controls,now);
  resources(add,host,now);
  intervals(add,analytics,now);
  return [...active.values()].sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical'));
}
