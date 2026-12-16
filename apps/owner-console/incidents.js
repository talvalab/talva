'use strict';

let signalRange,signalFilter,serviceFilter;
function resetSignalFilters(){signalRange=60;signalFilter='All';serviceFilter='All'}
resetSignalFilters();

function signalLinks(){
  const {security,service,edge}=data.signals,group=el('div','signal-links');
  for(const [key,label,value,sub] of [
    ['attacks','Attack signals',security.recent+edge.total,'5 min · '+fmt(security.recent)+' console / '+(edge.sites.some(row=>row.state==='observed')?fmt(edge.total)+' sites':'sites unavailable')],
    ['degradations','Degradations',service.active.length,'Active issues · '+service.history.filter(x=>x.state==='recovered').length+' recovered']
  ]){
    const btn=control('',()=>{view=key;render();$('heading').scrollIntoView({block:'nearest'});$('result').focus({preventScroll:true})},'signal-link');
    const title=element('span');title.append(element('b',label),element('small',sub));
    btn.append(icon(key),title,element('strong',fmt(value)),el('span','go','→'));
    btn.setAttribute('aria-label','Open '+label);group.append(btn);
  }
  return group;
}
function switcher(choices,selected,change,label){
  const row=el('div','switchset');
  row.setAttribute('role','group');row.setAttribute('aria-label',label);
  for(const key of choices){
    const button=control(typeof key==='number'?key+' min':key,()=>{
      change(key);
      [...row.children].forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    });
    button.setAttribute('aria-pressed',String(key===selected));row.append(button);
  }
  return row;
}
const hhmm=at=>new Date(at).toISOString().slice(11,16);
function timeline(parent,rows,now,startedAt,range){
  const end=Math.floor(now/60000)*60000,start=end-(range-1)*60000;
  const counts=Array(range).fill(0);
  for(const r of rows)if(r.minute>=start)counts[(r.minute-start)/60000]+=r.count;
  const max=Math.max(...counts,1);
  const ns='http://www.w3.org/2000/svg',plot=document.createElementNS(ns,'svg');
  plot.setAttribute('viewBox','0 0 780 82');plot.setAttribute('preserveAspectRatio','none');
  plot.setAttribute('role','img');plot.setAttribute('aria-label','Blocked console requests by minute. Peak '+Math.max(...counts));
  const label=el('div','signal-axis');
  label.append(element('span',hhmm(start)+' UTC'),element('span','Peak '+fmt(Math.max(...counts))+' / min'),element('span',hhmm(end)));
  const itemWidth=780/counts.length;
  for(const [i,count] of counts.entries()){
    const rect=document.createElementNS(ns,'rect'),time=start+i*60000,unknown=time+60000<=startedAt;
    const height=count?Math.max(6,78*count/max):4;
    for(const [k,v] of Object.entries({x:i*itemWidth+1,y:80-height,width:itemWidth-2,height,rx:2,
      class:unknown?'unmeasured':count?'blocked':'quiet'}))rect.setAttribute(k,v);
    const title=document.createElementNS(ns,'title');
    title.textContent=hhmm(time)+' UTC · '+(unknown?'Before monitoring':fmt(count)+' blocked');
    rect.append(title);plot.append(rect);
  }
  parent.append(plot,label);
}
function eventRow(row,attack){
  const tile=el('section','incident');
  const top=el('div','incident-heading'),kind=attack?row.severity:row.state==='active'?row.severity:row.state;
  top.append(el('span','event-state '+kind,kind),el('strong','',row.title),el('span','event-source',row.source));
  const meta=el('div','event-meta');
  if(attack){
    meta.append(element('strong',fmt(row.count)+(row.count===1?' refusal':' refusals')),
      element('span',dateText(row.lastAt)));
  }else{
    const state=row.state==='active'?'Active':row.state==='recovered'?'Recovered':row.state==='planned'?'Maintenance':'Last status unknown';
    meta.append(element('strong',state),element('span','First seen '+dateText(row.firstAt)),
      element('span',(row.state==='recovered'?'Recovered ':'Last seen ')+dateText(row.state==='recovered'?row.endedAt:row.lastAt)));
    const elapsed=Math.floor(((row.state==='recovered'?row.endedAt:row.lastAt)-row.firstAt)/1000);
    if(elapsed>0)meta.append(element('span',Math.floor(elapsed/60)+'m '+elapsed%60+'s observed'));
  }
  tile.append(top,para(row.detail),meta);
  return tile;
}
function attackView(body){
  const {security,edge,now,startedAt}=data.signals;
  sec(body,'Blocked requests','These signals can include expired sessions, mistakes or suspicious traffic. They cannot establish an attack or identify a person.');
  const sitesReporting=edge.sites.filter(row=>row.state==='observed');
  const instruments=tiles([['Console · 5 min',fmt(security.recent)],['Sites · 5 min',sitesReporting.length?fmt(edge.total):'—'],
    ['Site reporting',sitesReporting.length+' / '+data.sites.length]]);
  body.append(instruments);
  const head=el('div','signal-bar'),chart=el('div','signal-plot'),filters=el('div','signal-bar'),results=el('div','incident-feed');
  const stats=el('span','counter'),labels={All:null,'Sign-in':['login','session','frozen'],Requests:['origin','csrf','format','limit'],Approvals:['approval','policy']};
  let limit=10;
  function draw(){
    const since=(Math.floor(now/60000)-signalRange+1)*60000;
    const rows=security.rows.filter(row=>row.minute>=since&&(!labels[signalFilter]||labels[signalFilter].includes(row.code)));
    stats.textContent=fmt(rows.reduce((n,row)=>n+row.count,0))+' blocked';
    chart.replaceChildren();timeline(chart,rows,now,startedAt,signalRange);
    results.replaceChildren(...rows.slice(0,limit).map(r=>eventRow(r,true)));
    if(!rows.length)results.append(el('p','empty-signal','No console refusals recorded for this selection.'));
    if(rows.length>limit)results.append(control('Show more',()=>{limit+=10;draw()}));
  }
  head.append(element('h3','Console timeline'),switcher([5,15,60],signalRange,val=>{signalRange=val;limit=10;draw()},'Time range'));
  filters.append(switcher(Object.keys(labels),signalFilter,val=>{signalFilter=val;limit=10;draw()},'Signal type'),stats);
  body.append(head,chart,filters,results,para('One row per reason per UTC minute. Notices become warnings after three refusals in a minute. Throttling is always flagged.'));
  draw();
  body.append(element('h3','Website blocks'),para('Five-minute counters from configured local sites. Coverage · '+edge.state+'. Missing or stale counters are excluded.'));
  if(edge.sites.length){
    const rows=edge.sites.map(r=>[r.site,r.state,...['host','origin','method','size','rate'].map(k=>r.state==='observed'?r.counts[k]:'—'),
      r.state==='observed'?r.total:'—',dateText(r.observedAt)]);
    body.append(table(['Site','Feed','Host','Origin','Method','Size','Rate','Total','Last sample'],rows));
  }
  body.append(para('Changing the console timeline does not change the site window. No IP addresses, wallet data or request bodies are collected by these counters.'));
  const protection=el('section','site-protection');
  protection.setAttribute('aria-label','Website protection');
  siteProtection(protection);
  body.append(protection);
}

// Only the enrolled control inventory can supply a target. Unsigned traffic
// counters never select a site, trigger a command or change its parameters.
function siteProtection(body){
  body.append(element('h3','Protect a website'));
  if(!data.controls){
    body.append(para('Monitoring only. A verified site journal and a local listener are required for signed controls.'));
    return;
  }
  body.append(para('Check the site independently before acting. A signed pause blocks all new requests to one local website and its APIs for five minutes from issue. It affects every visitor. Other sites, public DNS, validators and transactions are unaffected.'));
  const active=el('div','protection-active');
  const available=[];
  for(const state of data.controls){
    const row=data.sites.find(s=>s.site===state.site);
    if(!state.paused){
      if(row?.state==='responding')available.push(state);
      continue;
    }
    const observed=row?.state==='unavailable'&&row.status===503;
    const card=el('section','summary-box'),line=el('div','site-line');
    line.append(element('strong',state.site+' website · signed pause'),el('span','event-state '+(observed?'warning':'critical'),
      observed?'HTTP 503 observed':'Pause unconfirmed'));
    const resume=control('Review reopening '+state.site,async()=>{
      if(refreshPending||Date.now()>=state.until){await sync();return}
      resume.disabled=true;
      try{await authorize('maintenance',{site:state.site,mode:'resume',durationSeconds:0,expectedRevision:state.revision})}
      finally{resume.disabled=false}
    });
    card.append(line,para('Until '+dateText(state.until)+' · Revision '+state.revision),resume);
    active.append(card);
  }
  if(active.childElementCount)body.append(active);
  if(!available.length){
    body.append(para('No responding sites are available for a new pause. Check Site controls.'));
    return;
  }
  const panel=el('div','protection-review'),select=element('select'),name=element('input');
  const target=element('label','Local website'),confirmation=element('label','Retype the site name');
  select.append(new Option('Choose a site',''));
  for(const state of available)select.append(new Option(state.site,state.site));
  name.autocomplete='off';name.autocapitalize='none';name.spellcheck=false;name.maxLength=20;
  target.append(select);confirmation.append(name);
  const selected=()=>available.find(s=>s.site===select.value);
  const ready=()=>name.value===selected()?.site;
  const review=control('Review 5-minute pause',async()=>{
    if(!ready()||refreshPending)return;
    const state=selected();
    name.value='';review.disabled=true;select.disabled=name.disabled=true;
    try{await authorize('maintenance',{site:state.site,mode:'pause',durationSeconds:300,expectedRevision:state.revision})}
    finally{select.disabled=name.disabled=false}
  },'danger-button');
  select.onchange=()=>{
    name.value='';name.disabled=!selected();review.disabled=true;
    name.placeholder=selected()?.site??'';
  };
  name.oninput=()=>{review.disabled=!ready()};
  select.onchange();
  panel.append(target,confirmation,review);
  body.append(panel,para('Both pause and early resume require a new offline signature. Check the response here after signing. A refresh clears unfinished selections.'));
}
function serviceView(body){
  const {service,now,gaps}=data.signals;
  const planned=(data.controls??[]).filter(c=>c.paused&&c.until>now&&data.sites.some(s=>s.site===c.site&&s.state==='unavailable'&&s.status===503));
  const recovered=service.history.filter(row=>row.state==='recovered');
  sec(body,'Service health','Local observations of nodes, block times, website responses and host resources. A failed check can have multiple causes.');
  body.append(tiles([['Active issues',service.active.length],['Recovered · 1 hour',recovered.length],['Planned pauses',planned.length]]));
  for(const c of planned)body.append(el('p','planned-pause','Planned maintenance · '+c.site+' until '+dateText(c.until)));
  const bar=el('div','signal-bar'),results=el('div','incident-feed');
  let limit=10;
  function draw(){
    const rows=[...service.active,...service.history].filter(r=>serviceFilter==='All'||
      (serviceFilter==='Other'?!['active','recovered'].includes(r.state):serviceFilter.toLowerCase()===r.state));
    results.replaceChildren(...rows.slice(0,limit).map(r=>eventRow(r,false)));
    if(!rows.length)results.append(el('p','empty-signal','No service issues recorded for this selection.'));
    if(rows.length>limit)results.append(control('Show more',()=>{limit+=10;draw()}));
  }
  bar.append(element('h3','Incident history'),switcher(['All','Active','Recovered','Other'],serviceFilter,key=>{serviceFilter=key;limit=10;draw()},'Incident status'));
  body.append(bar,results);draw();
  if(gaps||service.discarded)body.append(para('Sampling gaps · '+gaps+' / older rows dropped at capacity · '+service.discarded));
  body.append(element('h3','Monitoring coverage'));
  kv(body,[['Node observations',data.nodes.fresh+' fresh of '+data.nodes.configured+' · '+data.nodes.state],
    ['Local listeners',data.sites.filter(s=>s.state!=='not configured').length+' of '+data.sites.length+' configured'],
    ['Block window',data.analytics.state],['Host',dateText(data.host.observedAt)]]);
  body.append(para('The service samples configured endpoints and this host every 30 seconds, even when signed out. Block intervals and the primary application detail update on dashboard refresh. Other includes missing evidence and transitions to planned maintenance.'));
}
function signalPanel(body,key){
  const line=el('div','livebar');
  line.append(el('span','timestamp','As of '+dateText(data.signals.now)),control(autoRefresh?'Stop refresh':'Refresh every 15s',()=>{autoRefresh=!autoRefresh;render()},autoRefresh?'on':''));
  body.append(line);
  if(key==='attacks')attackView(body);else serviceView(body);
  body.append(el('p','monitor-note','Local monitoring since '+dateText(data.signals.startedAt)+'. Blocked console requests and closed incidents stay in memory for up to an hour. Restarting the service clears this history.'));
}
