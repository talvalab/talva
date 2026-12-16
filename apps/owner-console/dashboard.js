'use strict';
// Only build DOM nodes from authenticated responses. No third-party code or remote telemetry.
const extraIcons={
  attacks:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM12 7v5m0 4v.2',
  degradations:'M2 5l7 7 4-4 9 10m-7 0h7v-7M2 21h20',
  activity:'M2 12h4l4-9 4 18 4-9h4',registry:'M5 3h15v18H5zM2 8h5M2 16h5M11 9h5m-5 5h5',
  receipts:'M12 3a9 9 0 1 1-8 5M3 3v6h6m3-2v6l4 2',
  infrastructure:'M3 4h18v6H3zM3 14h18v6H3zM7 7h1m-1 10h1',
  sites:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3q-9 9 0 18 9-9 0-18',
  backups:'M4 10a8 8 0 1 1 1 7M3 4v7h7m2-3v5l3 2',
  products:'M4 4h6v6H4zm10 0h6v6h-6zm-10 10h6v6H4zm13-1v8m-4-4h8',
  governance:'M5 11l6 6 9-12M3 21h18',work:'M3 17l6-7 4 4 8-10m-7 0h7v7M3 21h18',
  roles:'M8 10a4 4 0 1 0 0-8 4 4 0 1 0 0 8M2 21v-2a6 6 0 0 1 12 0v2m2-9 2 2 4-5',
  safety:'M12 3 2 21h20zM12 10v4m0 3v.1'
};
const dateText=at=>at?new Date(at).toISOString().replace('T',' ').slice(0,19)+' UTC':'—';
const fmt=n=>typeof n==='number'?n.toLocaleString('en-US',{maximumFractionDigits:3}):'—';
const el=(tag,cls,text)=>{const e=element(tag,text);e.className=cls;return e};
const small=(key)=>key?key.slice(0,8)+'…'+key.slice(-8):'—';
const para=text=>element('p',text);
const sec=(body,title,note)=>{body.append(element('h2',title));if(note)body.append(para(note))};
function control(label,fn,kind=''){
  const b=el('button',kind,label);b.type='button';b.onclick=attempt(fn);return b;
}
async function publicAccount(text){
  if(!/^tlvdev1[a-f0-9]{74}$/.test(text))return null;
  const raw=new TextEncoder().encode(text.slice(0,71));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
  const checksum=[...digest.slice(0,5)].map(b=>b.toString(16).padStart(2,'0')).join('');
  return checksum===text.slice(-10)?text.slice(7,71):null;
}
function describeIntent(c){
  const d=c.data;
  if(c.action==='lockdown')return 'Lock this owner identity until two recovery holders replace its key offline. This ends all sessions.';
  if(c.action==='maintenance'){
    const site='the local '+d.site+' website and its APIs';
    const intent=d.mode==='pause'?'Pause '+site+' for '+d.durationSeconds+' seconds from issue':'Reopen '+site;
    return intent+' · revision '+d.expectedRevision+'. Validators and ledger operations continue.';
  }
  if(c.action==='promote')return 'Activate the approved staging status only · revision '+d.revision+' · '+small(d.commit);
  if(c.action==='review')return 'Record external approvals for review '+small(d.operation)+'. No payment will be sent.';
  return ({login:'Start a five-minute owner session',export:'Download private records in plaintext',
    checkpoint:'Sign the current audit head',entry:'Record a private ledger entry',budget:'Record an expense limit for this month',
    prepare:'Create a treasury review. No payment will be sent.',observe:'Save a public account for observation',
    unwatch:'Remove the account from this private list',backup:'Save a local encrypted snapshot',drill:'Verify an isolated copy of the latest backup',
    'logout-all':'Revoke every console session'})[c.action]??'Unsupported request';
}
function startCountdown(){
  clearInterval(ticker);
  const update=()=>{
    if(!data)return;
    const remaining=Math.ceil((data.expires-Date.now())/1000);
    if(remaining<=0){locked();return}
    const timer=$('countdown');timer.hidden=false;
    timer.textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
    if(autoRefresh&&['status','attacks','degradations'].includes(view)&&!refreshPending&&!document.hidden&&!$('proof').open&&Date.now()-data.host.observedAt>=15000)
      sync().catch(()=>{autoRefresh=false;$('note').textContent='Automatic refresh stopped. Check access and retry.'});
  };
  update();ticker=setInterval(update,1000);
}
function tiles(values){
  const shelf=el('dl','tiles');
  for(const [name,number,hint] of values){
    const cell=element('div');cell.append(element('dt',name),element('dd',number??'—'));
    if(hint)cell.append(element('small',hint));shelf.append(cell);
  }
  return shelf;
}
function kv(body,pairs){body.append(list(pairs))}
function activityGraph(parent,analytics){
  const chart=el('section','activity-chart'),bar=el('div','chart-toolbar');
  const title=element('div');title.append(element('h2','Block activity'),el('p','chart-sub',analytics.blocks.length?
    'Heights '+fmt(analytics.fromHeight)+' – '+fmt(analytics.toHeight)+'  /  '+analytics.blocks.length+' local blocks':'Two trusted genesis pins required'));
  bar.append(title);chart.append(bar);
  if(!analytics.blocks.length){chart.append(para(analytics.source));parent.append(chart);return}
  const group=el('div','switchset');bar.append(group);
  const area=el('div','chart-area'),legend=el('div','chart-detail');
  const svg=(tag,attrs,text)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,v] of Object.entries(attrs))node.setAttribute(key,v);
    if(text!==undefined)node.textContent=text;
    return node;
  };
  const renderGraph=metric=>{
    const isTx=metric==='transactions',unit=isTx?' tx':' ms',series=analytics.blocks;
    for(const btn of group.children)btn.setAttribute('aria-pressed',String(btn.dataset.metric===metric));
    const max=Math.max(1,...series.map(b=>b[metric]??0)),top=isTx?Math.ceil(max/3)*3:Math.ceil(max/300)*300;
    const root=svg('svg',{viewBox:'0 0 820 170',role:'img','aria-label':(isTx?'Transactions':'Block interval')+' per block. Maximum '+fmt(max)+unit});
    for(const i of [0,1,2,3]){
      const y=12+i*45;
      root.append(svg('path',{d:'M50 '+y+'H816',class:'axis'}),svg('text',{x:40,y:y+5,'text-anchor':'end'},fmt(top*(3-i)/3)));
    }
    let path='',firstX=0;
    const width=766/series.length;
    let selected=null;
    const info=(b,mark)=>{
      selected?.classList.remove('active');selected=mark;mark.classList.add('active');
      legend.replaceChildren(element('strong','Block '+fmt(b.height)),element('span',dateText(b.time)),element('span',fmt(b.transactions)+' tx'),
        element('span',b.intervalMs===null?'No predecessor':fmt(b.intervalMs)+' ms'));
    };
    const dots=[];
    series.forEach((b,i)=>{
      if(b[metric]===null)return;
      const h=135*b[metric]/top,x=50+(i+.5)*width,y=147-h;
      if(!path)firstX=x;
      path+=(path?' L':'M')+x+' '+y;
      const mark=isTx?svg('rect',{x:x-width*.33,y:147-Math.max(2,h),width:width*.66,height:Math.max(2,h),rx:3,class:b[metric]?'sample':'idle'}):
        svg('circle',{cx:x,cy:y,r:4,class:'sample'});
      const g=svg('g',{tabindex:'0',role:'img','aria-label':'Block '+b.height+', '+fmt(b[metric])+unit});
      g.append(mark,svg('rect',{x:x-width*.5,y:0,width,height:160,fill:'transparent'}));
      for(const name of ['pointerenter','focus','click'])g.addEventListener(name,()=>info(b,mark));
      dots.push(g);info(b,mark);
    });
    if(!isTx&&path)root.append(svg('path',{d:path+'V147H'+firstX+'Z',class:'area'}),svg('path',{d:path,class:'trace'}));
    if(!dots.length)legend.textContent='No interval measurements available.';
    root.append(...dots);area.replaceChildren(root);
  };
  for(const [key,title] of [['transactions','Transactions'],['intervalMs','Interval']]){
    const b=control(title,()=>renderGraph(key));b.dataset.metric=key;group.append(b);
  }
  chart.append(area,legend);parent.append(chart);renderGraph('transactions');
}
function alertPanel(body){
  if(!data.alerts.length){body.append(el('p','ok','No active warnings from connected monitors.'));return}
  for(const {level,title,detail} of data.alerts){
    const item=el('div','callout '+level);item.append(element('strong',title),element('span',detail));body.append(item);
  }
}
function decorate(body,n){
  const a=data.analytics,v=data.nodes,eco=a.tokenomics,host=data.host;
  $('urgent').hidden=!data.alerts.some(x=>x.level==='danger');
  $('urgent').textContent=$('urgent').hidden?'':data.alerts.find(x=>x.level==='danger').title+' · Check Emergency';
  if(view==='status'){
    $('metrics').replaceChildren();
    for(const [label,number,hint] of [
      ['Block height',fmt(n.height),'Primary application'],
      ['Fresh nodes',v.fresh+' / '+v.configured,'Configured endpoints'],
      ['Transactions',fmt(a.transactions),a.blocks.length?a.blocks.length+' recent blocks':'Window unavailable'],
      ['Mean interval',a.avgBlockMs?fmt(Math.round(a.avgBlockMs))+' ms':'—','Recent local blocks']]){
      const c=el('div','metric');c.append(element('span',label),element('strong',number),element('small',hint));$('metrics').append(c);
    }
    const line=el('div','livebar');line.append(el('span','timestamp','Checked '+dateText(host.observedAt)),
      control(autoRefresh?'Stop refresh':'Refresh every 15s',()=>{autoRefresh=!autoRefresh;render()},autoRefresh?'on':''));
    body.append(line,signalLinks());
    activityGraph(body,a);
    const stack=el('div','spotlights'),left=el('section','summary-box'),right=el('section','summary-box');
    left.append(element('h2','Owner attention'));alertPanel(left);
    right.append(element('h2','Company overview'));
    kv(right,[['Fee allocation',tlv(n.fees?.company)],['Watch balance',tlv(n.treasury?.watchedAccount?.balance)],
      ['Pending reviews',data.queue.filter(p=>p.expires>Date.now()&&!data.reviews.some(r=>r.operation===p.operation)).length],
      ['Last checkpoint',dateText(data.audit.slice().reverse().find(e=>e.action==='checkpoint')?.time)]]);
    stack.append(left,right);body.append(stack);
  }else{
    $('metrics').replaceChildren();
    $('metrics').append(tiles([['Height',fmt(n.height)],['Nodes',v.fresh+' / '+v.configured],['Checked',new Date(host.observedAt).toISOString().slice(11,19)+' UTC']]));
  }
  if(view==='attacks'||view==='degradations')signalPanel(body,view);
  if(view==='activity'){
    activityGraph(body,a);
    body.append(para(a.source),tiles([['Recent rate',a.tps==null?'—':fmt(a.tps)+' tx/s'],['Direct volume',tlv(a.transferAtlv)],
      ['Fees',tlv(a.feesAtlv)],['Succeeded',fmt(a.success)],['Reverted',fmt(a.reverted)]]));
    if(a.blocks.length)body.append(table(['Height','Time · UTC','Tx','Interval · ms','Direct TLV · atlv','Fee · atlv'],
      a.blocks.slice().reverse().map(b=>[b.height,dateText(b.time),b.transactions,b.intervalMs,b.transferAtlv,b.feesAtlv])));
  }
  if(view==='economics'){
    sec(body,'Supply and rewards','Protocol pools and balances have separate purposes. Circulating float and actual vesting are unverified.');
    body.append(tiles([['Supply',tlv(n.supply)],['Burned',tlv(n.burned)],['Bonded',tlv(eco?.bonded)],
      ['Entitled',tlv(eco?.entitled)],['Distributed',tlv(eco?.distributed)],['Pending',tlv(eco?.pending)]]),
      table(['Reserve','Proposed allocation · TLV','Observed pool · TLV'],data.releaseDesk.allocations.map(x=>[x.label,BigInt(x.tlv).toLocaleString('en-US'),tlv(n.pools?.[x.id])])));
  }
  if(view==='economics'){
    const v=data.releaseDesk.vesting;
    body.append(element('h3','Vesting proposal'),para(v.source));
    if(v.state==='preview'){
      const choice=element('input'),month=element('label'),out=element('div');
      choice.type='range';choice.min=0;choice.max=v.months;choice.value=v.cliffMonths;
      choice.setAttribute('aria-label','Months since illustrative origin');
      const redraw=()=>{
        month.textContent='Model month '+choice.value+' / '+v.months+'  ·  no launch date or claim rights';
        out.replaceChildren(table(['Role','Vested','Locked','This month'],v.grants.map(g=>{
          const r=g.schedule[Number(choice.value)];
          return [g.role,tlv(r.vestedAtlv),tlv(r.lockedAtlv),tlv(r.incrementAtlv)];
        })));
      };
      choice.oninput=redraw;redraw();body.append(month,choice,out);
    }
  }
  if(view==='validators'&&eco)body.append(tiles([['Registered',fmt(eco.validatorCount)],['Registered power',fmt(eco.registeredPower)],['Bonded',tlv(eco.bonded)]]));
  if(view==='infrastructure'){
    const percentage=(free,total)=>total?fmt(Math.round((1-free/total)*100))+'%':'—';
    sec(body,'Console host','One local machine. CPU usage is sampled between observations. Storage covers the private state volume.');
    body.append(tiles([['CPU',host.cpuPercent===null?'—':host.cpuPercent+'%',host.parallelism+' logical capacity'],
      ['Memory used',percentage(host.memoryFree,host.memoryTotal),fmt(Math.round(host.memoryTotal/2**30))+' GiB installed'],
      ['Disk used',percentage(host.diskFree,host.diskTotal),host.diskFree?fmt(Math.floor(host.diskFree/2**30))+' GiB free':'No volume data']]));
    kv(body,[['Platform',host.platform],['Runtime','Node.js '+host.node],['Host uptime',fmt(Math.floor(host.uptimeSeconds/60))+' min'],
      ['Service memory',fmt(Math.round(host.processBytes/2**20))+' MiB'],['TLS expiry',dateText(host.certEnds)]]);
    body.append(fleetPanel(v));
  }
  if(view==='sites')sitesPanel(body);
  if(view==='registry')addressPanel(body);
  if(view==='receipts')historyPanel(body);
  if(view==='release'){
    sec(body,'Staging approval','Only one static local status message is eligible. Review the exact file and configuration digests offline. Three release signatures and a separate deployment signature are required before the owner can confirm.');
    const {state,candidate}=data.candidate;
    body.append(para('Local candidate · '+state));
    if(candidate){
      kv(body,[['Revision',candidate.revision],['Commit',candidate.commit],['Expires',dateText(candidate.expires)],['Package digest',candidate.digest]]);
      body.append(detail(candidate,'Bound fields'));
      if(state==='ready'){
        if(data.backup.state==='verified'&&Date.now()-data.backup.backupAt<86400000)
          body.append(control('Review staging change',()=>authorize('promote',candidate),'primary'));
        else body.append(para('Create and test a local backup from the last 24 hours first.'));
      }
    }
    sec(body,'Release checks','Public activation is disabled. Only a local staging artifact can be observed here.');
    body.append(table(['Approval','State'],data.releaseDesk.gates.map(row=>[row.id,row.status.replaceAll('_',' ')])));
  }
  if(view==='backups'){
    const b=data.backup;
    sec(body,'Encrypted snapshots','This saves the private console state on this host. Restore verification uses an isolated copy. Keep the separate seal and an independent backup offline.');
    body.append(tiles([['Status',b.state],['Snapshots',fmt(b.count)],['Last drill',dateText(b.drillAt)]]),para('Last snapshot · '+dateText(b.backupAt)));
    if(b.state==='invalid')body.append(el('p','warning','Verify the independent records and policy epoch before creating a new snapshot.'));
    if(b.state!=='not configured')body.append(button('backup',()=>authorize('backup')));
    if(b.backupAt&&b.state!=='invalid')body.append(button('drill',()=>authorize('drill')));
    body.append(para('A snapshot covers the last committed state before its own audit entry. A drill never replaces the active ledger.'));
  }
  if(view==='roles'){
    sec(body,'Owner and independent signers','Only one owner identity may open the private dashboard. Other roles verify specific requests outside it.');
    body.append(table(['Role','Required','Authority'],[
      ['Owner','1 dedicated key','View and sign private operations'],['Recovery','2 of 3','Replace owner offline and invalidate sessions'],
      ['Company','3 of 5 · 24 hours','Review a company request'],['Community','5 of 9 · 7 days','Review a community request'],
      ['Release','3 of 5 + owner','Approve a scoped staging artifact'],['Validator','Separate infrastructure','No signing access from this service']]));
    kv(body,[['Owner fingerprint',data.owner],['Identity epoch',data.epoch],['Session expires',dateText(data.expires)]]);
  }
  if(view==='safety'){
    sec(body,'Incident response','These operations affect the private console. Consensus and personal wallets are outside its authority.');
    alertPanel(body);
    body.append(element('h3','End all sessions'),para('Invalidate open sessions and pending approvals. A fresh signed login is required.'),button('revoke',()=>authorize('logout-all')),
      element('h3','Lock this owner identity'),para('Use only if access is at risk. This blocks login and all new commands until two of three independent recovery holders rotate the owner key offline. Existing site pauses keep their own expiry.'));
    const verify=el('label','verify-lock'),box=element('input');box.type='checkbox';
    verify.append(box,document.createTextNode('I have verified the offline recovery procedure.'));
    const lock=control('Lock owner access',()=>{if(box.checked)return authorize('lockdown')},'danger-button');
    lock.disabled=true;box.onchange=()=>{lock.disabled=!box.checked};body.append(verify,lock);
  }
  if(['governance','products','work'].includes(view))evidencePanel(body);
}

function sitesPanel(body){
  sec(body,'Company websites','Local HTTP availability is sampled independently from signed commands. Proposed domains are labels only. Pausing a site does not pause the ledger.');
  const ready=data.sites.filter(x=>x.state==='responding').length;
  body.append(tiles([['Responding',fmt(ready)+' / '+data.sites.length],['Paused',data.controls?data.controls.filter(x=>x.paused).length:'—'],
    ['Signed controls',data.controls?'Configured':'Unavailable']]));
  if(!data.controls)body.append(para('Enroll a dedicated site journal and public trust file from the private terminal to enable commands.'));
  const grid=el('div','services');
  for(const row of data.sites){
    const card=el('section','summary-box'),state=data.controls?.find(x=>x.site===row.site);
    card.dataset.site=row.site;
    const line=el('div','site-line');
    line.append(element('strong',row.domain),el('span','tag '+(row.state==='responding'?'good':''),row.state));
    card.append(line,el('p','site-detail',[
      row.status?'HTTP '+row.status+' · '+row.ms+' ms':'No local response',
      state?'Revision '+state.revision:'Monitoring only'].join('   /   ')));
    if(state){
      const actions=el('div','site-actions'),select=element('select');
      select.setAttribute('aria-label',row.site+' pause duration');
      for(const seconds of [300,900,1800,3600])select.append(new Option(seconds/60+' minutes',seconds));
      if(state.paused)actions.append(element('small','Until '+dateText(state.until)));
      else actions.append(select);
      const command=control(state.paused?'Resume':'Pause site',()=>authorize('maintenance',{site:row.site,mode:state.paused?'resume':'pause',
        durationSeconds:state.paused?0:Number(select.value),expectedRevision:state.revision}));
      command.setAttribute('aria-label',(state.paused?'Resume ':'Pause ')+row.site);
      actions.append(command);card.append(actions);
    }
    grid.append(card);
  }
  body.append(grid);
}
function addressPanel(body){
  sec(body,'Watch-only accounts','Save up to 12 public IDs under private labels. A label is not proof of ownership. The node is queried only when you choose Check balance.');
  body.append(form([['scope','scope',['company','founder','external']],['id','accountId']],'observe',row=>authorize('observe',row)));
  const grid=el('div','services');
  for(const {scope,id} of data.accounts){
    const card=el('section','summary-box'),balance=para('No snapshot requested');
    card.append(element('strong',scope),el('p','address',id),balance,
      control('Check balance',async()=>{const d=await api('/private/watch',{id});balance.textContent=tlv(d.balance)+' · '+dateText(d.observedAt)}),
      button('unwatch',()=>authorize('unwatch',{scope,id})));
    grid.append(card);
  }
  body.append(grid);
}
function historyPanel(body){
  sec(body,'Direct transfers and failed calls','Load up to 100 public receipts across the latest 32 heights. Amounts on failed calls are attempts. Index consistency does not prove finality.');
  const section=element('section');
  const read=control('Load receipts',async()=>{
    section.replaceChildren(para('Checking local receipts…'));
    let batch;
    try{batch=await api('/private/receipts')}catch{section.replaceChildren(para('A fresh, pinned primary and a consistent fleet are required.'));return}
    section.replaceChildren(para(batch.source));if(batch.state!=='observed')return;
    const filters=el('div','filters'),state=element('select'),query=element('input'),min=element('input'),scope=element('select');
    for(const s of ['All outcomes','success','reverted'])state.append(new Option(s,s));
    for(const s of ['All accounts','company','founder','external'])scope.append(new Option(s,s));
    query.placeholder='Public ID or contract';query.maxLength=66;min.placeholder='Minimum atlv';min.maxLength=48;
    for(const [node,label] of [[query,'ID filter'],[state,'Outcome'],[min,'Minimum'],[scope,'Watch label']]){
      node.setAttribute('aria-label',label);node.autocomplete='off';filters.append(node);
    }
    const results=element('div');
    const update=()=>{
      const rows=batch.rows.filter(r=>[r.id,r.sender,r.to].some(value=>value.includes(query.value.toLowerCase().trim()))&&
        (!state.selectedIndex||r.status===state.value)&&(!min.value||(/^\d+$/.test(min.value)&&BigInt(r.value)>=BigInt(min.value)))&&
        (!scope.selectedIndex||data.accounts.some(a=>a.scope===scope.value&&[r.sender,r.to].includes(a.id))));
      results.replaceChildren(para(rows.length+' shown · '+batch.total+' available'+(batch.truncated?' · window truncated':'')),
        table(['Height','ID','Status','From','To','Value · atlv','Fee · atlv'],rows.map(r=>[r.height,small(r.id),r.status,small(r.sender),small(r.to),r.value,r.fee])),
        detail(rows,'Full public references'));
    };
    filters.oninput=update;section.append(filters,results);update();
  });body.append(read,section);
}
function accountingPanel(body){
  sec(body,'Monthly cash flow','Amounts use integer minor units and UTC posting dates. Corrections apply to the month they were recorded. A budget tracks expenses without changing spending rights.');
  if(data.cashFlow.length)body.append(table(['Month','Asset','Income','Cost','Net','Limit','Remaining'],
    data.cashFlow.map(x=>[x.month,x.asset,x.revenue,x.expense,x.net,x.limit??'—',x.remaining??'—'])));
  body.append(form([['month','month'],['asset','asset',['GEL','USD','EUR','TLV']],['limit','limit']],'budget',x=>authorize('budget',x)));
}
function approvalPanel(body){
  if(!data.queue.length)return;
  sec(body,'Review queue','Only detached approvals from independent signers can be recorded. They cannot authorize settlement through this service.');
  for(const p of [...data.queue].reverse()){
    const card=el('section','summary-box'),seen=data.reviews.find(x=>x.operation===p.operation);
    const status=seen?'Reviewed':Date.now()<p.notBefore?'Time locked':Date.now()>=p.expires?'Expired':'Ready for review';
    card.append(element('strong',p.treasury+' · '+tlv(p.amount)+' · '+status),
      para(p.threshold+' approvals required · '+dateText(p.notBefore)+' – '+dateText(p.expires)),detail(p,'Exact proposal'));
    if(seen)card.append(detail(seen,'Verified signers'));
    if(status==='Ready for review'){
      const label=element('label','Detached signature array · JSON'),input=element('textarea');
      input.spellcheck=false;input.autocomplete='off';input.maxLength=32000;label.append(input);card.append(label,control('Verify signatures',async()=>{
        const proofs=JSON.parse(input.value);
        if(!Array.isArray(proofs)||proofs.length!==p.threshold||!proofs.every(x=>x&&Object.keys(x).length===2&&
          p.signers.includes(x.kid)&&/^[A-Za-z0-9_-]{4412}$/.test(x.signature)))throw new Error();
        input.value='';ask(await api('/private/review',{operation:p.operation,proofs}));
      }));
    }
    body.append(card);
  }
}
function evidencePanel(body){
  const l=data.labs,ready=l.state==='pinned';
  if(view==='products'){
    sec(body,'Product coverage','This inventory separates local tools, contract rehearsals and simulations. It does not report public availability.');
    body.append(table(['Service','Evidence source','Scope'],[
      ['Network · Scan · Grid','Configured nodes','Local RPC observations'],['Wallet','Extension '+data.releaseDesk.extension,'Devnet only'],
      ['Pay · Earn','Work and delegation tests','Disposable TLV'],['Swap · Lend · Flow','Contract exercise','Test asset'],
      ['Launch · ID · Grants','Contract exercise','Restricted demonstration'],['Market · Bridge','Simulations','External execution disabled'],
      ['USD · Vault','Token and escrow tests','No redemption'],['DAO · Intent','Payment rehearsal','Treasury vote only'],
      ['Proof','Signed inclusion bundle','No execution proof'],['Labs','Local samples','Single computer']]));
  }
  if(view==='governance'){
    sec(body,'Governance boundaries','The console cannot cast validator votes or change issuance. Treasury requests have independent approvals and clocks.');
    body.append(tiles([['Company · 3 of 5',data.queue.filter(x=>x.treasury==='company').length+' requests','24-hour delay'],
      ['Community · 5 of 9',data.queue.filter(x=>x.treasury==='community').length+' requests','7-day delay'],['Recorded reviews',data.reviews.length,'No execution access']]));
  }
  if(view==='work')sec(body,'Verified work shares','Existing test TLV is divided by accepted work. Work does not mint coins or determine consensus.');
  if(!ready){body.append(para('Historical Labs report · '+l.state+'. Configure a trusted report digest separately.'));return}
  body.append(el('div','callout attention','Historical rehearsal · '+dateText(l.created)+' · separate from live monitoring'));
  if(view==='work'){
    const total=l.workers.reduce((n,row)=>n+row.shares,0);
    body.append(tiles([['Accepted shares',total],['Distributed','9 test TLV'],['Payout fee',l.workFee+' atlv']]),
      table(['Participant','Shares','Weight','Distribution'],l.workers.map((w,i)=>['Worker '+(i+1),w.shares,(w.shares/total*100).toFixed(2)+'%',tlv(w.atlv)])),
      para('Account identifiers are excluded. This sample gives no estimate of future earnings.'));
  }else if(view==='governance')body.append(tiles([['Yes votes',l.daoVotes],['Reserved',l.reserved+' TLV'],['Released',l.disbursed+' TLV']]),
    para('Intent paid '+l.paid+' test TLV and refunded '+l.returned+' TLV. Delayed DAO execution was a clock simulation.'));
  else body.append(tiles([['Node tests',l.nodeTests],['Finance receipts',l.finance,l.reverts+' expected reverts'],['Automation receipts',l.automations],
    ['Earn claim',tlv(l.earned)],['TTUSD base units',l.testUnits],['Benchmark transfers',l.sequential+l.parallel]]));
  kv(body,[['Historical genesis',l.genesis],['Report SHA-256',l.digest]]);
}
