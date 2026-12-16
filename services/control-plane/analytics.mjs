// Aggregate read-only loopback observations. This module never handles a
// transaction wire, validator signature, signing key or account lookup.
import {get} from 'node:http';
import {cometGenesisPin} from '../network-observer/observer.mjs';
import {parseFleet} from './fleet.mjs';
import {amount} from './ledger.mjs';
import {hex,object,requireThat} from './policy.mjs';

const chain='talva-devnet-1', cap=10n**27n, unit=10n**18n, windowSize=32;
const pin=x=>hex(x)&&x!=='0'.repeat(64);
const height=x=>Number.isSafeInteger(x)&&x>0;
const balance=x=>amount(x)&&BigInt(x)<=cap;
const poolKeys=['security','ecosystem','company','community','founder','companyFees','ecosystemFees','rewardDust'];
const kinds=new Set(['register','transfer','delegate','undelegate','claim','withdraw','evm-create','evm-call']);

function hash(x){
  requireThat(typeof x==='string'&&pin(x.toLowerCase()));
  return x.toLowerCase();
}
function timestamp(s){
  requireThat(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(s));
  const ms=Date.parse(s);
  requireThat(Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===s.slice(0,19));
  return ms;
}
function recent(s){
  const age=Date.now()-timestamp(s);
  requireThat(age>=-5000&&age<=30000);
}
function decimalHeight(s){
  requireThat(typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s)&&height(Number(s)));
  return Number(s);
}

// No proxy agent, redirects, compression, credentials or caller-supplied URL.
// The same deadline bounds every request involved in a single sample.
async function read(port,path,limit,signal){
  requireThat(Number.isInteger(port)&&port>1023&&port<65536);
  const res=await new Promise((resolve,reject)=>{
    get({host:'127.0.0.1',port,path,agent:false,signal,maxHeaderSize:8192,
      headers:{accept:'application/json','accept-encoding':'identity'}},resolve).on('error',reject);
  });
  try{
    requireThat(res.statusCode===200&&!res.headers['content-encoding']&&
      Number(res.headers['content-length']??0)<=limit);
    const chunks=[];
    let size=0;
    for await(const chunk of res){
      size+=chunk.length;
      requireThat(size<=limit);
      chunks.push(chunk);
    }
    const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
    requireThat(object(body)&&!Object.hasOwn(body,'error'));
    return body;
  }finally{res.destroy()}
}

// Shared server-side readers for the explicit receipt window. Neither reader
// is an HTTP route. Both callers discard all fields outside their projections.
export const readReceiptIndex=(port,signal)=>read(port,'/v1/receipts',512*1024,signal);
export const readAppStatus=(port,signal)=>read(port,'/v1/status',64*1024,signal);

function primaryNode(n,fleet,{rpcPort,expectedGenesis,chainId,cometGenesis,fleetPorts}){
  requireThat(chainId===chain&&pin(expectedGenesis)&&pin(cometGenesis)&&n.state==='observed'&&
    n.network===chain&&n.chainId===771811&&n.genesis===expectedGenesis&&pin(n.stateRoot)&&height(n.height));
  requireThat(['observed','height-skew','partial'].includes(fleet.state)&&fleet.primary?.state==='observed');
  const node=parseFleet(fleetPorts).find(row=>row.appPort===rpcPort);
  requireThat(node&&node.label===fleet.primary.label&&Array.isArray(fleet.rows));
  const primary=fleet.rows.find(row=>row.label===node.label);
  requireThat(primary?.state==='observed'&&pin(primary.block)&&pin(primary.appRoot)&&
    [primary.cometHeight,primary.appHeight].every(h=>height(h)&&Math.abs(h-n.height)<=2));
  recent(primary.blockAt);
  for(const row of fleet.rows){
    requireThat(row.state!=='conflict');
    if(row.appHeight===n.height)requireThat(row.appRoot===n.stateRoot);
  }
  return {...node,primary};
}

// /blockchain returns at most 20 descending summaries. Keep one preceding
// timestamp for the first interval and include the fleet tip for comparison.
async function history(n,node,signal){
  const {cometPort,primary}=node;
  const start=Math.max(1,n.height-windowSize+1);
  const end=Math.max(n.height,primary.cometHeight);
  const pages=[];
  for(let lo=Math.max(1,start-1);lo<=end;lo+=20){
    const hi=Math.min(lo+19,end);
    pages.push(read(cometPort,'/blockchain?minHeight='+lo+'&maxHeight='+hi,96*1024,signal).then(({result})=>{
      const list=result.block_metas;
      const last=decimalHeight(result.last_height);
      requireThat(last>=hi&&last<=n.height+2&&Array.isArray(list)&&list.length===hi-lo+1);
      return list.reverse().map(({block_id,header,num_txs},i)=>{
        const h=lo+i;
        requireThat(header.chain_id===chain&&decimalHeight(header.height)===h&&
          typeof num_txs==='string'&&/^(?:[0-9]|1[0-6])$/.test(num_txs));
        const id=hash(block_id.hash),ms=timestamp(header.time);
        if(h===primary.cometHeight)requireThat(id===primary.block&&header.time===primary.blockAt);
        if(h===n.height+1)requireThat(hash(header.app_hash)===n.stateRoot);
        if(h===primary.appHeight+1)requireThat(hash(header.app_hash)===primary.appRoot);
        return {height:h,ms,id,parent:header.last_block_id?.hash,transactions:Number(num_txs)};
      });
    }));
  }
  const rows=(await Promise.all(pages)).flat();
  let previous;
  const blocks=[],seen=new Set();
  for(const r of rows){
    requireThat(!seen.has(r.id));
    seen.add(r.id);
    if(r.height===1)requireThat(r.parent==='');
    if(previous)requireThat(hash(r.parent)===previous.id&&r.ms>previous.ms);
    if(r.height>=start&&r.height<=n.height){
      blocks.push({height:r.height,time:new Date(r.ms).toISOString(),transactions:r.transactions,
        intervalMs:previous?r.ms-previous.ms:null,transferAtlv:null,feesAtlv:null});
    }
    previous=r;
  }
  recent(blocks.at(-1).time);
  return blocks;
}

function tokenomics(n,status){
  requireThat(status.network===chain&&status.chainId===771811&&status.genesis===n.genesis&&
    height(status.height)&&status.height>=n.height&&status.height<=n.height+2&&pin(status.stateRoot));
  const same=status.height===n.height;
  if(same)requireThat(status.stateRoot===n.stateRoot&&status.supply===n.supply&&status.burned===n.burned&&
    ['company','ecosystem','rewards','burn'].every(k=>status.fees?.[k]===n.fees?.[k]));
  requireThat(balance(n.supply)&&balance(n.burned)&&BigInt(n.supply)+BigInt(n.burned)===cap&&
    n.fees?.burn===n.burned&&n.fees.company===n.burned&&n.fees.ecosystem===n.burned&&
    amount(n.fees.rewards)&&String(BigInt(n.burned)*3n+BigInt(n.fees.rewards))===n.splitTotal&&object(n.pools));
  const pools={};
  let reserved=0n;
  for(const key of poolKeys){
    if(!Object.hasOwn(n.pools,key))continue;
    const value=n.pools[key];
    requireThat(balance(value)&&(!same||status.pools?.[key]===value));
    pools[key]=value;
    reserved+=BigInt(value);
  }
  requireThat(reserved<=BigInt(n.supply));
  const result={supply:n.supply,burned:n.burned,pools,entitled:null,distributed:null,unearned:null,
    pending:null,bonded:null,validatorCount:null,registeredPower:null};
  if(same&&['entitled','distributed','unearned'].some(k=>Object.hasOwn(status,k))){
    const {entitled,distributed,unearned}=status;
    requireThat([entitled,distributed,unearned].every(balance)&&balance(pools.security)&&
      BigInt(entitled)<=cap/2n&&BigInt(pools.security)+BigInt(distributed)===cap/2n);
    const pending=BigInt(entitled)-BigInt(distributed)-BigInt(unearned);
    requireThat(pending>=0n);
    Object.assign(result,{entitled,distributed,unearned,pending:String(pending)});
  }
  // Only the existing overview's stable snapshot can bind these rows to H.
  const rows=n.validators?.rows;
  if(n.snapshotStable===true&&Array.isArray(rows)){
    requireThat(rows.length===4&&new Set(rows.map(v=>v.id)).size===4);
    let bonded=0n,registeredPower=0;
    for(const {id,bond,power} of rows){
      requireThat(pin(id)&&balance(bond)&&height(power)&&BigInt(power)===BigInt(bond)/unit);
      bonded+=BigInt(bond);
      registeredPower+=power;
    }
    requireThat(reserved+bonded<=BigInt(n.supply));
    Object.assign(result,{bonded:String(bonded),registeredPower,validatorCount:rows.length});
  }
  return result;
}

// The receipt index is optional and bounded. Missing or inconsistent coverage
// invalidates the entire value series. Never turn an unknown volume into zero.
function aggregateReceipts(blocks,index,n,end){
  const totals=blocks.map(()=>({count:0,volume:0n,fees:0n}));
  let success=0,reverted=0,volume=0n,fees=0n,allFees=0n,burn=0n;
  for(const [key,r] of Object.entries(index)){
    requireThat(pin(key)&&r.txId===key&&height(r.height)&&r.height<=end&&balance(r.fee)&&r.fee!=='0');
    if(r.height>n.height)continue;
    allFees+=BigInt(r.fee);
    burn+=BigInt(r.fee)/10n;
    if(r.height<blocks[0].height)continue;
    requireThat(kinds.has(r.kind)&&balance(r.value)&&['success','reverted'].includes(r.status));
    const row=totals[r.height-blocks[0].height];
    row.count++;
    row.fees+=BigInt(r.fee);
    fees+=BigInt(r.fee);
    if(r.status==='reverted'){
      requireThat(r.kind==='evm-call'||r.kind==='evm-create');
      reverted++;
    }else{
      success++;
      if(r.kind==='transfer'){
        requireThat(r.value!=='0');
        row.volume+=BigInt(r.value);
        volume+=BigInt(r.value);
      }
    }
  }
  requireThat(String(allFees)===n.splitTotal&&String(burn)===n.burned&&
    totals.every((v,i)=>v.count===blocks[i].transactions));
  for(const [i,b] of blocks.entries()){
    b.transferAtlv=String(totals[i].volume);
    b.feesAtlv=String(totals[i].fees);
  }
  return {success,reverted,transferAtlv:String(volume),feesAtlv:String(fees)};
}

export async function chainAnalytics(network,nodes,options){
  try{
    const node=primaryNode(network,nodes,options);
    const signal=AbortSignal.timeout(1800);
    const {result}=await read(node.cometPort,'/genesis',256*1024,signal);
    requireThat(cometGenesisPin(result.genesis)===options.cometGenesis);
    const blocks=await history(network,node,signal);
    const transactions=blocks.reduce((sum,b)=>sum+b.transactions,0);
    const timed=blocks.filter(b=>b.intervalMs!==null);
    const elapsed=timed.reduce((sum,b)=>sum+b.intervalMs,0);
    const timedCount=timed.reduce((sum,b)=>sum+b.transactions,0);
    const index=transactions?await readReceiptIndex(node.appPort,signal).catch(()=>null):null;
    const status=await readAppStatus(node.appPort,signal);
    for(const row of nodes.rows){
      if(row.appHeight===status.height)requireThat(row.appRoot===status.stateRoot);
    }
    const economics=tokenomics(network,status);
    let values={transferAtlv:null,feesAtlv:null,success:null,reverted:null};
    if(!transactions){
      requireThat(blocks[0].height!==1||network.splitTotal==='0');
      values={transferAtlv:'0',feesAtlv:'0',success:0,reverted:0};
      for(const b of blocks){b.transferAtlv='0';b.feesAtlv='0'}
    }else if(index){
      try{values=aggregateReceipts(blocks,index,network,status.height)}catch{/* Withhold inconsistent receipt metrics. */}
    }
    return {state:'observed',source:'Local block metadata and application snapshots. Volume covers successful direct TLV transfers only.',
      independentlyVerified:false,fromHeight:blocks[0].height,toHeight:blocks.at(-1).height,blocks,transactions,
      avgBlockMs:elapsed?elapsed/timed.length:null,tps:elapsed?timedCount*1000/elapsed:null,
      ...values,tokenomics:economics};
  }catch{
    return {state:'withheld',source:'No consistent recent local block window under both genesis pins.',
      independentlyVerified:false,blocks:[],tokenomics:null};
  }
}
