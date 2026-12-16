'use strict';
const $=id=>document.getElementById(id);
const strings={
  attacks:'Attack signals',degradations:'Degradations',status:'Command center', activity:'Block activity', registry:'Address book', receipts:'Transfer history',
  infrastructure:'Infrastructure', sites:'Site controls', safety:'Emergency', backups:'Backups',
  products:'Ecosystem', work:'Mining rewards', roles:'Access policy', governance:'Governance',
  budget:'Set budget', month:'Month · UTC', limit:'Expense limit · minor units', observe:'Add watch', scope:'Account label',
  backup:'Create snapshot', drill:'Test recovery', lockdown:'Lock owner access', review:'Check approvals',
  unwatch:'Remove watch', maintenance:'Review change', realtime:'Refresh every 15s',
  validators: 'Validators',
  release: 'Deployments',
  logout: 'Sign out',
  collected: 'Cumulative company fee share',
  credited: 'Current protocol fee pool',
  observedWallet: 'Watched treasury account',
  spendState: 'Spending authorization',
  noSpending: 'Disabled · prepare only',
  notBalance: 'Accrued fees, the protocol pool and the watched account are separate. Do not sum them, or treat them as withdrawable funds.',
  unpinned: 'Network unavailable: configure the trusted development genesis first.',
  wrongNetwork: 'Network unavailable: the node’s genesis does not match.',
  noNetwork: 'Network unavailable: no consistent data from the pinned local node.',
  height: 'Observed height',
  company: 'Company fees · atlv',
  burn: 'Burned · atlv',
  assets: 'Watch account',
  transfers: 'Receipt',
  economics: 'Economics',
  finance: 'Company finance',
  treasury: 'Treasury',
  security: 'Security',
  reports: 'Reports',
  unavailable: 'Unavailable',
  error: 'Request rejected or unavailable. Check access, time and input.',
  private: 'Off-chain records only. Totals exclude protocol balances and do not convert currencies.',
  lookup: 'Inspect',
  amount: 'Amount · minor units',
  reference: 'Unique source reference',
  reverses: 'Corrects reference',
  asset: 'Asset',
  category: 'Category',
  entry: 'Review entry',
  prepare: 'Prepare only',
  target: 'Destination · tlvdev1 address',
  policy: 'Review only. Company: 3 of 5 and 24 hours. Community: 5 of 9 and 7 days. No transaction is broadcast.',
  export: 'Export JSON',
  checkpoint: 'Sign checkpoint',
  revoke: 'Revoke all sessions',
  watch: 'Local node observation only. Not independently verified. No control or identity inferred.',
  done: 'Proof accepted.',
  alerts: 'Authentication and approvals · Last 40 events',
  save: 'This download contains private records. Save it only to encrypted storage.',
  atlv: 'Amount · atlv',
  accountId: 'Public tlvdev1 address',
  receiptId: 'Transaction ID · 64 hex',
};
let csrf='',challenge,data,view='status',timer,ticker,refreshPending=false,sessionVersion=0,autoRefresh=false;
const t=k=>strings[k];
const element=(tag,body)=>{const el=document.createElement(tag);if(body!==undefined)el.textContent=body;return el};
function detail(obj,title='Source data'){
  const disclosure=element('details');
  disclosure.append(element('summary',title+' · JSON'),element('pre',JSON.stringify(obj,null,2)));
  return disclosure;
}
function list(rows){
  const dl=element('dl');dl.className='facts';
  for(const [key,value] of rows){
    const row=element('div');row.append(element('dt',key),element('dd',value??t('unavailable')));dl.append(row);
  }
  return dl;
}
function table(headings,rows){
  const wrapper=element('div');wrapper.className='scroll';
  const grid=element('table'), header=grid.createTHead().insertRow();
  for(const label of headings)header.append(element('th',label));
  const body=grid.createTBody();
  for(const row of rows){
    const tr=body.insertRow();
    for(const value of row)tr.insertCell().textContent=value??t('unavailable');
  }
  wrapper.append(grid);
  return wrapper;
}
const icons={
  status:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  assets:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1 -6 0a3 3 0 0 1 6 0',
  transfers:'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 13h4',
  economics:'M4 20v-7m6 7V4m6 16V9m5 11H2',
  finance:'M3 5h18v14H3zM7 10h10M7 14h5',
  treasury:'M2 8l10-5 10 5H2zM5 11v6m7-6v6m7-6v6M3 20h18',
  validators:'M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3m-6 3v-3h12v3',
  release:'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10',
  security:'M12 2L4 5v7q0 6 8 10 8-4 8-10V5zM9 12l2 2 4-4',
  reports:'M5 3h10l4 4v14H5zM9 11h6M9 15h6'
};
function icon(key){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  line.setAttribute('d',icons[key]??extraIcons[key]);svg.append(line);return svg;
}

function locked(){
  resetSignalFilters();sessionVersion++;clearInterval(ticker);autoRefresh=false;view='status';
  for(const id of ['urgent','countdown']){$(id).hidden=true;$(id).textContent=''}
  for(const id of ['request','signature'])$(id).value='';
  $('intent').textContent='';$('views').replaceChildren();$('mobile-view').replaceChildren();
  clearTimeout(timer);csrf='';data=null;challenge=null;$('desk').hidden=$('logout').hidden=true;
  $('gate').hidden=false;$('result').replaceChildren();$('metrics').replaceChildren();$('instance').textContent='';$('heading').textContent='';$('proof').close();
}
async function api(path,payload=null){
  const version=sessionVersion;
  const res=await fetch(path,{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
    signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json','X-Talva-CSRF':csrf},body:JSON.stringify(payload)});
  if(version!==sessionVersion)throw new Error();
  if(!res.ok){if(res.status===403||res.status===503)locked();throw new Error()}
  const value=await res.json();
  if(version!==sessionVersion)throw new Error();
  return value;
}
function attempt(fn){return async e=>{e?.preventDefault();$('note').textContent='';try{await fn(e)}catch{$('note').textContent=t('error')}}}
function button(label,fn){const b=element('button',t(label));b.type='button';b.onclick=attempt(fn);return b}
function ask(c){if($('proof').open)return;
  $('intent').textContent=describeIntent(c);challenge=c;$('request').value=JSON.stringify(c);$('signature').value='';$('proof').showModal()}
function authorize(action,data=null){return api('/private/challenge',{action,data}).then(ask)}
async function sync(){
  if(refreshPending)return;
  const token=csrf;
  refreshPending=true;$('refresh').disabled=true;
  try{
    const snapshot=await api('/private/overview');
    if(!token||csrf!==token||snapshot.expires<=Date.now())return;
    data=snapshot;$('gate').hidden=true;$('desk').hidden=$('logout').hidden=false;render();
    clearTimeout(timer);timer=setTimeout(locked,Math.max(0,data.expires-Date.now()));
    startCountdown();
  }finally{refreshPending=false;$('refresh').disabled=false}
}
function form(spec,action,onSubmit){
  const f=element('form');
  for(const [name,label,options] of spec){
    const l=element('label',t(label)),ctrl=element(Array.isArray(options)?'select':'input');ctrl.name=name;ctrl.autocomplete='off';
    if(Array.isArray(options))for(const v of options)ctrl.append(new Option(v,v));
    else{
      ctrl.required=name!=='reverses';
      ctrl.spellcheck=false;
      if(label==='accountId'||name==='destination'){
        ctrl.maxLength=81;ctrl.pattern='tlvdev1[a-f0-9]{74}';ctrl.placeholder='tlvdev1…';
        ctrl.oninput=()=>ctrl.setCustomValidity('');
      }else
      if(['reference','reverses'].includes(name)){ctrl.maxLength=40;ctrl.pattern='[a-zA-Z0-9][a-zA-Z0-9._:\\x2d]{0,39}'}
      else if(name==='id'||name==='destination'){ctrl.maxLength=64;ctrl.pattern='[a-f0-9]{64}'}
      else if(name==='month'){ctrl.type='month';ctrl.value=new Date().toISOString().slice(0,7);ctrl.maxLength=7}
      else{ctrl.inputMode='numeric';ctrl.maxLength=48;ctrl.pattern='[1-9][0-9]{0,47}'}
    }
    l.append(ctrl);f.append(l);
  }
  const b=element('button',t(action));b.className='primary';f.append(b);
  f.onsubmit=attempt(async()=>{
    const row=Object.fromEntries(new FormData(f));
    for(const [name,label] of spec){
      if(label!=='accountId'&&name!=='destination')continue;
      const id=await publicAccount(row[name]);
      if(!id){
        f.elements[name].setCustomValidity('Check the public test address and its checksum.');
        f.elements[name].reportValidity();return;
      }
      row[name]=id;
    }
    return onSubmit(row);
  });return f;
}
const tlv=atlv=>{
  if(typeof atlv!=='string'||!/^[0-9]+$/.test(atlv))return t('unavailable');
  const s=atlv.padStart(19,'0'),fraction=s.slice(-18).replace(/0+$/,'');
  return s.slice(0,-18)+(fraction?'.'+fraction:'')+' TLV';
};
function treasuryCards(info){
  const section=element('dl');section.className='treasury-grid';
  for(const [label,value,key] of [
    ['collected',tlv(info?.accruedProtocolFees),'accrued'],
    ['credited',tlv(info?.creditedProtocolPool),'pool'],
    ['observedWallet',tlv(info?.watchedAccount?.balance),'account'],
    ['spendState',t('noSpending'),'permission']]){
    const card=element('div');card.className='metric';card.dataset.treasury=key;
    card.append(element('dt',t(label)),element('dd',value));section.append(card);
  }
  return section;
}
const fleetState={
  observed:'Observed', 'height-skew':'Different heights', partial:'Partial coverage', unavailable:'Unavailable',
  'not-configured':'No configured endpoints', unpinned:'Genesis pin required', conflict:'Conflicting observations',
  'app-only':'Application only', 'wrong-app':'Wrong application identity', 'wrong-consensus':'Wrong consensus identity',
  'consensus-unavailable':'Consensus unavailable', behind:'Catching up or lagging', stale:'Stale tip',
};
function fleetPanel(n){
  const panel=element('section');panel.id='node-fleet';panel.setAttribute('aria-labelledby','fleet-heading');
  const heading=element('h2','Configured nodes');heading.id='fleet-heading';panel.append(heading);
  panel.append(element('p',n.scope),list([
    ['Fleet observation',fleetState[n.state]],['Last checked · UTC',n.checkedAt],
    ['Application reports',n.reported+' of '+n.configured],
    ['Fresh application and consensus observations',n.fresh+' of '+n.configured],
    ['Same-height application comparisons',n.appComparisons],
    ['Same-height consensus comparisons',n.blockComparisons],
    ['Primary fee source',n.primary?.label??'Separate configured local application endpoint'],
  ]));
  if(n.state==='conflict')panel.append(element('p','Same-height disagreement. No accounting values are shown from these observations.'));
  else if(n.state==='height-skew')panel.append(element('p','Heights differ. Roots and block hashes are compared only at the same height.'));
  if(n.rows.length){
    const cards=element('div');cards.className='fleet-grid';
    for(const node of n.rows){
      const card=element('article');card.className='fleet-node';card.dataset.state=node.state;
      card.append(element('h3',node.label),element('strong',fleetState[node.state]),element('p',node.reason),
        list([['Source',node.source],['Application height',node.appHeight],['Consensus height',node.cometHeight],
          ['Block time · UTC',node.blockAt]]));
      if(node.appRoot||node.block)card.append(detail({applicationStateRoot:node.appRoot,consensusBlockHash:node.block},'Observed hashes'));
      cards.append(card);
    }
    panel.append(cards);
  }
  return panel;
}
function render(){
  const n=data.network,body=$('result');
  $('instance').textContent=data.chainId+' / '+data.instance.slice(0,16);
  $('heading').textContent=t(view);
  $('metrics').replaceChildren();
  for(const [k,v] of [['height',n.height],['company',n.fees?.company],['burn',n.burned]]){
    const card=element('div');card.className='metric';card.append(element('span',t(k)),element('strong',v??t('unavailable')));$('metrics').append(card);
  }
  $('views').replaceChildren();
  const mobile=$('mobile-view');
  mobile.replaceChildren();
  for(const k of ['status','attacks','degradations','activity','validators','receipts','transfers','registry','assets','economics','finance','treasury',
    'work','products','governance','infrastructure','sites','release','backups','security','roles','safety','reports']){
    const group={status:'Monitor',activity:'Network',registry:'Accounts',economics:'Finance',products:'Products',infrastructure:'Operations',security:'Protection'}[k];
    if(group)$('views').append(element('span',group));
    const tab=button(k,()=>{
      view=k;render();body.focus({preventScroll:true});
      $('heading').scrollIntoView({block:'nearest'});
    });
    if(k==='attacks'||k==='degradations'){
      const indicator=k==='attacks'?(data.signals.security.recent+data.signals.edge.total):data.signals.service.active.length;
      if(indicator)tab.classList.add('has-signal');
    }
    tab.prepend(icon(k));tab.setAttribute('aria-pressed',String(view===k));$('views').append(tab);
    mobile.append(new Option(t(k),k,false,view===k));
  }
  body.tabIndex=-1;body.replaceChildren();
  mobile.onchange=attempt(()=>{view=mobile.value;render()});
  decorate(body,n);
  if(view==='status'||view==='economics'){
    if(view==='economics')body.append(element('h2','Fee reconciliation'));
    if(n.state!=='observed')body.append(element('p',t(n.state==='unpinned'?'unpinned':n.state==='wrong-genesis'?'wrongNetwork':'noNetwork')));
    body.append(element('p',t('watch')));
    if(n.feeSuppression)body.append(element('p','Accounting withheld. '+n.feeSuppression));
    if(view==='status')body.append(fleetPanel(data.nodes),element('h3','Primary application'),list([
      ['Accounting scope','Primary local application only; not a fleet total'],['Data source',n.source],['Last checked',n.observedAt],['Genesis',n.genesis],['State root',n.stateRoot],
      ['Registered validators',n.validators?.rows?.length],['Receipt index',n.review?.coverage??n.review?.source]
    ]));
    if(view==='economics'){
      body.append(treasuryCards(n.treasury),element('p',t('notBalance')),
        element('p','Primary local application only. No node totals are added together.'));
      if(n.fees)body.append(table(['Fee allocation','Reported · atlv','From receipts · atlv'],
        ['company','ecosystem','rewards','burn'].map(k=>[k,n.fees[k],n.review?.expectedFees?.[k]])));
      body.append(element('p',n.review?.coverage??n.review?.source??t('unavailable')));
    }
    body.append(detail(view==='status'?n:{network:n.network,source:n.source,observedAt:n.observedAt,
      asset:n.asset,denomination:n.denomination,pools:n.pools,reconciliation:n.review,fees:n.fees,supply:n.supply,burned:n.burned,splitTotal:n.splitTotal,feeBurnMatchesCumulative:n.feeBurnMatchesCumulative}));
  }
  if(view==='assets'||view==='transfers'){
    const result=element('div');body.append(element('p',t('watch')),form([['id',view==='assets'?'accountId':'receiptId']],'lookup',async row=>{
      const d=await api('/private/'+(view==='assets'?'watch':'receipt'),row);result.replaceChildren(list(Object.entries(d)),detail(d));
    }),result);
  }
  if(view==='finance'){
    accountingPanel(body);
    body.append(element('h2','Private ledger'),element('p',t('private')));
    if(data.totals.length)body.append(table(['Asset','Net','Unit'],data.totals.map(v=>[v.asset,v.net,v.denomination])));
    body.append(element('h3','New entry'),element('p','Enter USD and EUR in cents, GEL in tetri and TLV in atlv.'),form([['category','category',['revenue','expense','correction']],['asset','asset',['GEL','USD','EUR','TLV']],['amount','amount'],['reference','reference'],['reverses','reverses']],'entry',row=>authorize('entry',{...row,reverses:row.reverses||null})),
      detail({net:data.totals,entries:data.entries}));
  }
  if(view==='treasury'){
    approvalPanel(body);
    body.append(element('h2','Treasury positions'),treasuryCards(n.treasury),element('p',t('notBalance')),
      ...(n.feeSuppression?[element('p','Accounting withheld. '+n.feeSuppression)]:[]),
      element('h3','Prepare a review'),element('p',t('policy')),form([['treasury','treasury',['company','community']],['destination','target'],['amount','atlv']],'prepare',row=>authorize('prepare',{...row,asset:'TLV'})),detail(data.queue,'Review queue ('+data.queue.length+')'));
  }
  if(view==='validators'){
    body.append(fleetPanel(data.nodes),element('h3','Registered validator set'));
    body.append(element('p',n.validators?.scope??n.validators?.source??n.source));
    if(n.validators?.rows)body.append(table(['Validator ID','Power','Bond · atlv'],n.validators.rows.map(v=>[v.id,v.power,v.bond])));
    body.append(detail(n.validators??{source:n.source}));
  }
  if(view==='release')body.append(element('h2','Staging canary'),element('p',data.release.source),detail(data.release));
  if(view==='security')body.append(element('p',t('alerts')),table(['Event','Action','Outcome','Time · UTC'],data.audit.slice().reverse().map(e=>[e.sequence,e.action,e.outcome,new Date(e.time).toISOString()])),
    button('revoke',()=>authorize('logout-all')),detail({owner:data.owner,epoch:data.epoch,head:data.head,events:data.audit}));
  if(view==='reports')body.append(element('p',t('save')),button('export',()=>authorize('export')),button('checkpoint',()=>authorize('checkpoint')));
}
$('theme').onclick=()=>{
  const dark=document.documentElement.dataset.theme!=='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('theme').setAttribute('aria-pressed',String(dark));
};
$('cancel').onclick=()=>$('proof').close();
$('proof').onclose=()=>{$('request').value='';$('signature').value='';$('intent').textContent='';challenge=null};
$('login').onclick=attempt(async()=>ask(await api('/auth/challenge')));
$('logout').onclick=attempt(async()=>{try{await api('/private/logout')}finally{locked()}});
$('refresh').onclick=attempt(sync);
$('confirm').onclick=attempt(async()=>{
  const c=challenge;
  const text=$('signature').value;
  $('proof').close();
  const proof=JSON.parse(text);
  if(!proof || Object.keys(proof).length!==2 || proof.kid!==c.kid || typeof proof.kid!=='string' || typeof proof.signature!=='string'||!/^[0-9a-f]{64}$/.test(proof.kid)||!/^[A-Za-z0-9_-]{4412}$/.test(proof.signature))throw new Error();
  const out=await api(c.action==='login'?'/auth/verify':'/private/confirm',{nonce:c.nonce,proof:{kid:proof.kid,signature:proof.signature}});
  if(out.csrf)csrf=out.csrf;
  if(['logout-all','lockdown'].includes(c.action)){
    locked();$('note').textContent=c.action==='lockdown'?'Owner access locked. Rotate the owner key with two recovery signatures.':'All sessions revoked.';return;
  }
  if(out.report||out.checkpoint){
    const link=element('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(out)],{type:'application/json'}));link.download='talva-'+c.action+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  await sync();$('note').textContent=t('done');
});
window.addEventListener('pagehide',locked);
document.addEventListener('visibilitychange',()=>{if(data&&Date.now()>=data.expires)locked()});
$('logout').textContent=t('logout');
