import {amount} from './ledger.mjs';
import {requireThat,hex,object} from './policy.mjs';
export function dimensioned(s,chainId) {
  requireThat(object(s) && s.network===chainId && s.chainId===771811 && hex(s.genesis) && hex(s.stateRoot)
    && Number.isSafeInteger(s.height) && s.height>0 && amount(s.supply) && amount(s.burned) && object(s.fees),'incomplete status');
  const fees={};
  for (const k of ['company','ecosystem','rewards','burn']) { requireThat(amount(s.fees[k])); fees[k]=s.fees[k]; }
  const pools={};
  for(const name of ['security','ecosystem','company','community','founder','companyFees','ecosystemFees','rewardDust']){
    if(s.pools?.[name]!==undefined){requireThat(amount(s.pools[name]));pools[name]=s.pools[name]}
  }
  const total=Object.values(fees).reduce((a,b)=>a+BigInt(b),0n);
  return {source:'local application RPC · unverified observation',height:s.height,genesis:s.genesis,
    stateRoot:s.stateRoot,network:s.network,chainId:s.chainId,supply:s.supply,burned:s.burned,
    asset:'TLV',denomination:'atlv',fees,pools,splitTotal:total.toString(),
    feeBurnMatchesCumulative:fees.burn===s.burned,observedAt:new Date().toISOString()};
}
async function query(port,path){
  requireThat(Number.isInteger(port) && port>1023 && port<65536);
  const res=await fetch('http://127.0.0.1:'+port+'/v1/'+path,{redirect:'error',signal:AbortSignal.timeout(1500)});
  requireThat(res.ok && res.body);
  const chunks=[]; let bytes=0;
  for await (const chunk of res.body) { bytes+=chunk.length;requireThat(bytes<65536);chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString());
}
export async function networkStatus(chainId,port=18545,expectedGenesis=null) {
  const unavailable={source:'Local RPC unavailable or incompatible',observedAt:new Date().toISOString()};
  if(!hex(expectedGenesis))return {...unavailable,state:'unpinned'};
  try {
    const s=dimensioned(await query(port,'status'),chainId);
    if(s.genesis!==expectedGenesis)return {...unavailable,state:'wrong-genesis'};
    return {...s,state:'observed'};
  }catch{return {...unavailable,state:'unavailable'}}
}

export function notOlder(candidate,checkpoint){
  return !checkpoint || (candidate.height>=checkpoint.height &&
    (candidate.height!==checkpoint.height || candidate.stateRoot===checkpoint.stateRoot));
}
export async function inspectReceipt(txId,chainId,port=18545,expectedGenesis=null,checkpoint=null) {
  requireThat(hex(txId));
  const status=await networkStatus(chainId,port,expectedGenesis);
  requireThat(status.genesis && notOlder(status,checkpoint),'no consistent chain');
  const tx=await query(port,'receipts/'+txId);
  const end=await networkStatus(chainId,port,expectedGenesis);
  requireThat(end.height>=status.height && (end.height!==status.height || end.stateRoot===status.stateRoot));
  requireThat(object(tx) && tx.txId===txId && Number.isSafeInteger(tx.height) && tx.height>0 && tx.height<=status.height
    && ['success','reverted'].includes(tx.status) && amount(tx.fee) && amount(tx.value) && hex(tx.sender)
    && typeof tx.to==='string' && tx.to.length<=66 && typeof tx.kind==='string' && tx.kind.length<=24);
  return {txId,height:tx.height,status:tx.status,sender:tx.sender,to:tx.to,kind:tx.kind,value:tx.value,fee:tx.fee,
    expectedCompanyFee:(BigInt(tx.fee)/10n).toString(),asset:'TLV',denomination:'atlv',
    observedAt:status.observedAt,source:status.source,genesis:status.genesis};
}

export async function watchAccount(accountId,chainId,port=18545,expectedGenesis=null,checkpoint=null) {
  requireThat(hex(accountId));
  const status=await networkStatus(chainId,port,expectedGenesis);
  requireThat(status.genesis && notOlder(status,checkpoint),'no consistent chain');
  const a=await query(port,'accounts/'+accountId);
  const end=await networkStatus(chainId,port,expectedGenesis);
  requireThat(end.height===status.height && end.stateRoot===status.stateRoot);
  requireThat(object(a) && a.id===accountId && amount(a.balance));
  return {id:a.id,balance:a.balance,asset:'TLV',denomination:'atlv',observedAt:status.observedAt,source:status.source,
    scope:'watch-only · no ownership inference',genesis:status.genesis};
}

// Cross-check independently encoded receipt and pool figures. Neither is a light-client proof.
export function feeReview(status,receipts){
  requireThat(object(receipts));
  let company=0n,total=0n,latest=0;
  for(const [txId,r] of Object.entries(receipts)){
    requireThat(hex(txId) && object(r) && r.txId===txId && amount(r.fee)
      && Number.isSafeInteger(r.height) && r.height>0 && r.height<=status.height);
    latest=Math.max(latest,r.height);
    company+=BigInt(r.fee)/10n;
    total+=BigInt(r.fee);
  }
  // State.split rounds each receipt individually; the residual belongs to rewards.
  const tenth=company.toString();
  const expectedFees={company:tenth,ecosystem:tenth,burn:tenth,rewards:(total-3n*company).toString()};
  const credited=status.pools?.companyFees,ecosystemPool=status.pools?.ecosystemFees;
  // The devnet only creates these pool keys once fees accrue.
  const matchesPool=value=>(value===undefined?'0':value)===tenth;
  return {source:status.source,asset:'TLV',denomination:'atlv',observedAt:status.observedAt,
    receipts:Object.keys(receipts).length,lastReceiptHeight:latest||null,expectedCompany:tenth,expectedFees,
    reportedCompany:status.fees?.company,creditedPool:credited??null,reportedTotal:status.splitTotal,
    receiptTotal:total.toString(),coverage:'local receipt index; completeness and finality not proven',
    matches:total.toString()===status.splitTotal && status.burned===tenth
      && Object.entries(expectedFees).every(([key,value])=>status.fees?.[key]===value)
      && matchesPool(credited) && matchesPool(ecosystemPool)};
}
export async function overview(chainId,port,expectedGenesis=null,watchedTreasury=null,checkpoint=null){
  const s=await networkStatus(chainId,port,expectedGenesis);
  s.treasury={asset:'TLV',denomination:'atlv',
    accruedProtocolFees:null,creditedProtocolPool:null,watchedAccount:null,spendAuthorization:'not-enabled'};
  if(!s.genesis)return s;
  if(!notOlder(s,checkpoint))return {state:'inconsistent',source:'Local RPC unavailable or inconsistent',
    observedAt:s.observedAt,treasury:s.treasury};
  s.treasury.accruedProtocolFees=s.fees.company;
  // An absent fee pool is documented as zero only at zero accrued fees.
  s.treasury.creditedProtocolPool=s.pools.companyFees ?? (s.fees.company==='0'?'0':null);
  const [validators,receipts,account]=await Promise.allSettled([query(port,'validators'),query(port,'receipts'),
    hex(watchedTreasury)?query(port,'accounts/'+watchedTreasury):Promise.resolve(null)]);
  const end=await networkStatus(chainId,port,expectedGenesis);
  if(!end.genesis || end.height<s.height || (end.height===s.height && end.stateRoot!==s.stateRoot))return {
    state:end.genesis?'inconsistent':end.state,source:'Local RPC unavailable or inconsistent',
    observedAt:end.observedAt,treasury:{asset:'TLV',denomination:'atlv',accruedProtocolFees:null,
      creditedProtocolPool:null,watchedAccount:null,spendAuthorization:'not-enabled'}};

  s.snapshotStable=end.height===s.height && end.stateRoot===s.stateRoot;
  s.validators={source:'validator set unavailable'};
  s.review={source:'incomplete receipt index or exceeds 64 KiB; no reconciliation'};
  try {
    const list=validators.value;
    requireThat(Array.isArray(list) && list.length>0 && new Set(list.map(v=>v.id)).size===list.length);
    const rows=list.map(({id,power,bond})=>{
      requireThat(hex(id) && Number.isSafeInteger(power) && power>0 && amount(bond));
      return {id,power,bond};
    });
    s.validators={source:s.source,observedAt:s.observedAt,asset:'TLV',denomination:'atlv',
      scope:'registered validators; participation and operator ownership not verified',rows};
  } catch {/* secondary source unavailable */}
  if(s.snapshotStable){
    try{s.review=feeReview(s,receipts.value)}catch{/* inconsistent snapshot */}
    const a=account.value;
    if(a && object(a) && a.id===watchedTreasury && amount(a.balance)){
      s.treasury.watchedAccount={id:a.id,balance:a.balance,scope:'watch-only',observedAt:s.observedAt};
    }
  }else{
    s.validators={source:'snapshot changed during read; refresh'};
    s.review={source:'snapshot changed during read; no reconciliation'};
  }
  return s;
}
