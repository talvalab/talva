import {hex,object,requireThat} from './policy.mjs';
import {cometGenesisPin} from '../network-observer/observer.mjs';
export const developmentFleet='18545:26657,18555:26667,18565:26677,18575:26687';
const validPin=v=>hex(v)&&v!=='0'.repeat(64);
const height=v=>Number.isSafeInteger(v)&&v>0;
const maxBytes=256*1024;
const why={
  observed:'Application and consensus endpoints responded under configured genesis pins.',
  unpinned:'A trusted application genesis is required; no requests were sent.',
  'app-only':'Application observed; consensus identity and freshness are not configured.',
  unavailable:'Application response unavailable or malformed.',
  'wrong-app':'Application network or genesis did not match its configured pin.',
  'consensus-unavailable':'Application observed; consensus data unavailable or malformed.',
  'wrong-consensus':'Consensus network or genesis did not match its configured pin.',
  behind:'Consensus reports catching up or its height differs materially from the application.',
  stale:'Consensus tip timestamp is older than 30 seconds.',
  conflict:'Configured nodes reported different roots or blocks at the same height.',
};
const diagnostic=state=>({state,reason:why[state]});
export function parseFleet(raw=developmentFleet){
  requireThat(typeof raw==='string'&&raw.length<=95,'invalid owner node configuration');
  if(raw==='off')return [];
  const pairs=raw.split(',');
  requireThat(pairs.length>=1&&pairs.length<=8,'invalid owner node count');
  const used=new Set();
  return pairs.map((pair,i)=>{
    requireThat(/^[1-9]\d{3,4}:[1-9]\d{3,4}$/.test(pair),'loopback port pairs required');
    const [appPort,cometPort]=pair.split(':').map(Number);
    for(const port of [appPort,cometPort]){
      requireThat(port>1023&&port<65536&&!used.has(port),'unique unprivileged loopback ports required');
      used.add(port);
    }
    return {label:'Node '+(i+1),appPort,cometPort};
  });
}

// Fixed read-only paths to numeric loopback; no caller-supplied URLs.
async function json(port,path){
  const res=await fetch('http://127.0.0.1:'+port+path,{
    redirect:'error',signal:AbortSignal.timeout(1200),headers:{accept:'application/json'}
  });
  if(!res.ok||!res.body||Number(res.headers.get('content-length'))>maxBytes){
    await res.body?.cancel().catch(()=>{});
    throw new Error('Unavailable response.');
  }
  const reader=res.body.getReader(), chunks=[];
  let bytes=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      requireThat(bytes<=maxBytes,'oversized response');
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{})}
  const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,bytes)));
  requireThat(object(result)&&!result.error,'invalid response');
  return result;
}
async function observe(node,policy){
  const base={label:node.label,source:'Configured local application RPC'};
  if(!validPin(policy.app))return {...base,...diagnostic('unpinned')};
  let app;
  try{app=await json(node.appPort,'/v1/status')}catch{return {...base,...diagnostic('unavailable')}}
  if(app.network!==policy.chain||app.chainId!==771811||app.genesis!==policy.app){
    return {...base,...diagnostic('wrong-app')};
  }
  if(!height(app.height)||!validPin(app.stateRoot))return {...base,...diagnostic('unavailable')};
  const data={...base,appHeight:app.height,appRoot:app.stateRoot};
  if(!validPin(policy.comet))return {...data,...diagnostic('app-only')};
  data.source='Configured local application and CometBFT RPC';
  try{
    const [genesis,result]=await Promise.all([json(node.cometPort,'/genesis'),json(node.cometPort,'/status')]);
    const status=result.result;
    if(genesis.result?.genesis?.chain_id!==policy.chain || status?.node_info?.network!==policy.chain ||
      cometGenesisPin(genesis.result.genesis)!==policy.comet)return {...data,...diagnostic('wrong-consensus')};
    const sync=status.sync_info,textHeight=sync?.latest_block_height,cometHeight=Number(textHeight);
    const block=typeof sync?.latest_block_hash==='string'?sync.latest_block_hash.toLowerCase():null;
    const blockAt=sync?.latest_block_time,time=Date.parse(blockAt);
    requireThat(typeof textHeight==='string'&&/^[1-9]\d{0,15}$/.test(textHeight)&&height(cometHeight)&&validPin(block)&&
      typeof sync.catching_up==='boolean'&&typeof blockAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(blockAt)&&
      Number.isFinite(time)&&time<=Date.now()+5000,'invalid consensus diagnostics');
    Object.assign(data,{cometHeight,block,blockAt});
    if(Date.now()-time>30000)return {...data,...diagnostic('stale')};
    if(sync.catching_up||Math.abs(cometHeight-app.height)>2)return {...data,...diagnostic('behind')};
    return {...data,...diagnostic('observed')};
  }catch{return {...data,...diagnostic('consensus-unavailable')}}
}
function compare(rows){
  const conflicts=new Set();
  let appComparisons=0,blockComparisons=0;
  for(let i=0;i<rows.length;i++){
    for(let j=i+1;j<rows.length;j++){
      const [a,b]=[rows[i],rows[j]];
      const appMatch=a.appHeight!==undefined&&a.appHeight===b.appHeight;
      const blockMatch=a.cometHeight!==undefined&&a.cometHeight===b.cometHeight;
      if(appMatch)appComparisons++;
      if(blockMatch)blockComparisons++;
      if((appMatch&&a.appRoot!==b.appRoot)||(blockMatch&&a.block!==b.block)){
        conflicts.add(i);conflicts.add(j);
      }
    }
  }
  return {appComparisons,blockComparisons,conflicts};
}
export function createFleet(raw,{chain,app,comet,primaryPort}){
  const nodes=parseFleet(raw);
  let inflight,cache,savedAt=0;
  async function sample(){
    const observations=await Promise.all(nodes.map(node=>observe(node,{chain,app,comet})));
    const {conflicts,appComparisons,blockComparisons}=compare(observations);
    const fresh=observations.filter((row,index)=>row.state==='observed'&&!conflicts.has(index)).length;
    const reported=observations.filter(row=>row.appHeight!==undefined).length;
    const primary=nodes.findIndex(node=>node.appPort===primaryPort);
    const skew=new Set(observations.map(row=>row.appHeight)).size>1||
      new Set(observations.map(row=>row.cometHeight)).size>1;
    return {
      scope:'Configured loopback endpoints only. Endpoint-reported data is not finality, validator signing activity, or discovery of the whole network.',
      checkedAt:new Date().toISOString(),configured:nodes.length,fresh,reported,
      independentlyVerified:false,appComparisons,blockComparisons,
      primary:primary<0?null:{label:nodes[primary].label,state:observations[primary].state},
      state:conflicts.size?'conflict':!nodes.length?'not-configured':!validPin(app)?'unpinned':
        !reported?'unavailable':fresh!==nodes.length?'partial':skew?'height-skew':'observed',
      rows:observations.map((row,index)=>conflicts.has(index)?{...row,...diagnostic('conflict'),readingState:row.state}:row)
    };
  }
  return ()=>{
    if(inflight)return inflight;
    if(cache&&Date.now()-savedAt<1500)return Promise.resolve(cache);
    inflight=sample().then(report=>{cache=report;savedAt=Date.now();return report}).finally(()=>{inflight=undefined});
    return inflight;
  };
}
export function accountingBlock(fleet){
  if(fleet.state==='conflict')return 'Same-height node disagreement';
  const state=fleet.primary?.state;
  if(state&&!['observed','app-only'].includes(state))return 'Primary node: '+why[state];
  return null;
}
export function withheldFees(network,fleet){
  const feeSuppression=accountingBlock(fleet);
  if(!feeSuppression||network.state!=='observed')return network;
  const {fees,pools,splitTotal,feeBurnMatchesCumulative,burned,...safe}=network;
  return {...safe,state:'inconsistent',feeSuppression,
    treasury:{asset:'TLV',denomination:'atlv',accruedProtocolFees:null,creditedProtocolPool:null,watchedAccount:null,spendAuthorization:'not-enabled'},
    review:{source:'Accounting withheld because configured node observations are inconsistent or stale.'},
    validators:{source:'Primary validator set withheld with accounting.'}};
}
