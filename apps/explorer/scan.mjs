import {a,E,t,data,get,icon,policy,shell} from '/ui.mjs'
const size=6
const format=v=>/^\d{1,80}$/.test(String(v)) ? String(v).padStart(19,'0').replace(/(\d{18})$/,'.$1').replace(/\.?0+$/,'')+' TLV':'—'
const compact=h=>'<span title="'+E(h)+'">'+E(h?.length>25?h.slice(0,10)+'…'+h.slice(-7):h)+'</span>'


const shapes={
 refresh:'M20 10a8 8 0 1 0-1.4 7M20 4v6h-6',
 node:'M2 12h5l3-8 4 16 3-8h5',
 networkID:'M12 8v4M5 16v-4h14v4M9 2h6v6H9zM2 16h6v6H2zm14 0h6v6h-6z',
 height:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 asOf:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
}
const glyph=k=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+shapes[k]+'"/></svg>'
// Decorative, not a representation of block counts or timing.
function weave(){
 const stack=(x,y,n)=>'<g transform="translate('+x+' '+y+')">'+Array.from({length:n},(_,i)=>
   '<path transform="translate(0 '+(-i*10)+')" d="M-65 0 0-32 65 0 0 32Z M-65 0 0 32 65 0v6L0 38-65 6ZM0 32v6" class="'+(i===n-1?'cap':'')+'"/>').join('')+'</g>'
 return '<svg class="scan-weave" viewBox="0 0 460 162" aria-hidden="true" fill="none" stroke="currentColor">'+
   Array.from({length:13},(_,i)=>'<path opacity=".3" d="M'+(-180+50*i)+' 0l325 162M'+(650-50*i)+' 0l-325 162"/>').join('')+
   stack(100,108,3)+stack(340,80,5)+stack(225,136,10)+'</svg>'
}
function notice(el,key){
 el.innerHTML='<p class="notice" role="status">'+t(key)+'</p>'
}
function form(){
 const options=['auto','block','tx','account','contract'].map(k=>'<option value="'+k+'">'+t(k)+'</option>').join('')
 return '<form id="query" role="search"><div class="scan-controls">'+
 '<select aria-label="'+t('type')+'" id="category">'+options+'</select>'+
 '<label for="identifier">'+icon('search',20)+'<input type="text" id="identifier" autocomplete="off" autocapitalize="off" autocorrect="off" maxlength="128" spellcheck="false" aria-label="'+t('query')+'" aria-describedby="validation" placeholder="'+t('query')+'"></label>'+
 '<button class="pill solid" type="submit">'+t('find')+icon('arrow')+'</button></div><p id="validation" role="alert"></p></form>'
}
function parse(kind,s) {
 const isHeight=/^[1-9]\d{0,14}$/.test(s), isTx=/^(?:0x)?[a-f\d]{64}$/i.test(s), isAccount=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(s)
 if(kind==='auto')kind=isHeight?'block':isTx?'tx':'account'
 if(kind==='block'&&isHeight)return 'block/'+s
 if(kind==='tx'&&isTx)return 'tx/'+s.replace(/^0x/i,'')
 if(kind==='contract'&&/^0x[a-f0-9]{40}$/i.test(s))return 'contract/'+s
 if(kind==='account'&&isAccount)return 'account/'+s
 return ''
}
function tabs(route){
 return '<nav class="tabs" aria-label="TalvaScan">'+['blocks','validators','economics','transparency'].map(k=>
 '<a href="#'+k+'"'+(k===route?' aria-current="page"':'')+'>'+t(k)+'</a>').join('')+'</nav>'
}
function telemetry(status){
 const state=status.failed??(status.catchingUp?'syncing':'online')
 const caption={offline:t('offline'),conflict:'Mismatch',syncing:'Syncing',online:t('online')}
 const cells=[['node',caption[state]],['networkID',status.network],['height',status.height??status.app?.height],['asOf',status.observed?.slice(11,19)?status.observed.slice(11,19)+' UTC':undefined]]
 return '<dl class="scan-stats" data-state="'+state+'">'+cells.map(([key,value])=>
 '<div><dt>'+glyph(key)+t(key)+'</dt><dd>'+E(value)+'</dd></div>').join('')+'</dl>'+
 (status.catchingUp?'<p class="notice">'+t('stale')+'</p>':'')+
 (status.app&&status.height===undefined?'<p class="notice">Application data only. Block and validator data are unavailable.</p>':'')
}
function records(kind,result){
 const link=kind==='block'&&result.txs.length?'<h3>'+t('transactions')+' · '+result.txs.length+' / '+result.transactions+'</h3><ul>'+result.txs.map(hash=>'<li>'+a('#tx/'+E(hash),E(hash),'link')+'</li>').join('')+'</ul>':''
 const rows=Object.entries(result).filter(([k])=>k!=='txs').map(([k,v])=>[k,['balance','value','fee','pending','claimable','delegated'].includes(k)?format(v):k==='receipt'&&v==='unavailable'?t('settlementUnknown'):v])
 if(kind==='block'&&result.signatures===undefined) rows.push(['finality',t('notFinal')])
 return '<h3>'+t(kind)+'</h3>'+data(rows)+link+(kind==='contract'?'<p>'+t('unverified')+'</p>':'')
}
// Keep column headers for assistive technology when rows stack on narrow screens.
function ledger(head,rows){
 return '<div class="scan-table"><table role="table"><thead role="rowgroup"><tr role="row">'+head.map(h=>'<th role="columnheader" scope="col">'+h+'</th>').join('')+
 '</tr></thead><tbody role="rowgroup">'+rows.map(row=>'<tr role="row">'+row.map((cell,i)=>'<td role="cell"><span aria-hidden="true">'+head[i]+'</span><div>'+cell+'</div></td>').join('')+'</tr>').join('')+'</tbody></table></div>'
}
async function loadBlocks(el,height,first,signal){
 if(!height)return notice(el,height===undefined?'unavailable':'none')
 const tip=Number(height)
 if(!Number.isSafeInteger(tip)||tip<1||first>tip)return notice(el,'none')
 const start=first||tip
 const blocks=await Promise.all(Array.from({length:Math.min(start,size)},(_,i)=>get('/api/block/'+(start-i),signal)))
 const newer=start<tip?a('#blocks/'+Math.min(tip,start+size),t('previous'),'pill'):''
 const older=start>size?a('#blocks/'+(start-size),t('next'),'pill'):''
 el.innerHTML='<div class="line"><h3>'+t(start===tip?'latest':'blocks')+'</h3><div class="scan-pages">'+newer+older+'</div></div>'+
 ledger(['Height','Block hash','Time (UTC)','Transactions','Reported signatures'],blocks.map(r=>[
   a('#block/'+E(r.height),'#'+E(r.height)+icon('out',14)),compact(r.hash),E(r.time?.replace('T',' ').slice(0,19)),E(r.transactions),
   r.signatures===undefined?'<span class="scan-unknown">Not reported</span>':E(r.signatures)
 ]))+'<p class="scan-note">Signature counts come from matching canonical commits reported by the node. Missing counts do not establish finality.</p>'
}
async function loadValidators(el,page,signal){
 const r=await get('/api/validators/'+page,signal)
 el.innerHTML='<div class="line"><h3>'+t('validators')+' · #'+E(r.height)+'</h3>'+
 '<div class="scan-pages">'+(page>1?a('#validators/'+(page-1),t('prevPage'),'pill'):'')+(page*10<Number(r.total)?a('#validators/'+(page+1),t('nextPage'),'pill'):'')+'</div></div>'+
 ledger([t('address'),t('power'),t('pubkey')],r.validators.map(v=>[E(v.address),E(v.power),E(v.pubkey)]))+
 '<p class="scan-note">Voting power is not a reward rate.</p>'
}
async function showEconomics(el,app,signal){
 const totals=app?.fees, keys=['company','rewards','ecosystem','burn']
 const complete=totals&&keys.every(k=>/^\d{1,80}$/.test(String(totals[k])))
 let html='<h3>'+t('economics')+'</h3>'
 if(app){
   const fee=complete?keys.reduce((s,k)=>s+BigInt(totals[k]),0n):undefined
   html+=data([['supply',format(app.supply)],['burned',format(app.burned)],['fees',format(fee)],...keys.map(k=>[k==='ecosystem'?'ecosystemFees':k,format(totals?.[k])])])
   if(app.pools)html+='<h3>'+t('pools')+'</h3>'+data(Object.entries(app.pools).map(([k,v])=>[k+'Reserve',format(v)]))
 }else html+='<p>'+t('noLink')+'</p>'
 el.innerHTML=html+'<section id="policy"></section>'
 await policy(el.querySelector('#policy'),signal)
}
export async function scan(signal){
 const [route,arg,extra]=(location.hash.slice(1)||'blocks').split('/')
 shell('<section class="scan"><div class="scan-mast">'+weave()+
 '<div class="line"><div class="eyebrow">'+t('devnet')+'</div><button class="pill" id="refresh">'+glyph('refresh')+t('retry')+'</button></div>'+
 '<h1><img src="/brand/scan.svg" alt="" width="48" height="48">TalvaScan</h1><p>'+t('body')+'</p>'+form()+'</div>'+
 '<div id="health" role="status">'+t('loading')+'</div>'+tabs(route)+'<div id="result" class="stack" aria-live="polite"></div></section>','scan')
 scrollTo(0,0)
 const result=document.querySelector('#result'), health=document.querySelector('#health'), refresh=document.querySelector('#refresh')
 const category=document.querySelector('#category'),id=document.querySelector('#identifier'),validation=document.querySelector('#validation')
 const hints={auto:t('query'),block:'Positive block height',tx:'64 hex digits (optional 0x)',account:'Canonical account ID',contract:'0x followed by 40 hex digits'}
 if(Object.hasOwn(hints,route)&&route!=='auto'&&arg){id.value=arg;category.value=route}
 category.onchange=()=>{
   id.placeholder=category.value==='auto'?'Height, tx hash or account ID':hints[category.value]
   id.setAttribute('aria-label',hints[category.value])
   validation.textContent=''
 }
 category.onchange()
 document.querySelector('#query').onsubmit=e=>{
   e.preventDefault()
   const path=parse(category.value,id.value.trim())
   if(!path){validation.textContent=category.value==='auto'?t('invalid'):'Expected: '+hints[category.value]+'.';id.focus();return}
   validation.textContent=''
   if(location.hash==='#'+path) refresh.click()
   else location.hash=path
 }
 async function run(){
   refresh.disabled=true
   result.replaceChildren()
   try {
     const status=await get('/api/status',signal).catch(e=>({failed:e.mismatch?'conflict':'offline'}))
     if(signal.aborted)return
     health.innerHTML=telemetry(status)
     if(status.failed==='conflict')return notice(result,'conflict')
     if(route==='economics')return await showEconomics(result,status.app,signal)
     if(route==='transparency'){
       const app=status.app??{}
       result.innerHTML='<h3>'+t('scope')+'</h3><p>'+t('coverage')+'</p>'+data([['networkID',status.network],['chainId',app.chainId],['genesis',status.genesis??app.genesis],['version',status.version],['stateRoot',app.stateRoot],['asOf',status.observed]])+
         '<div class="actions">'+a('/#governance',t('governance'),'pill')+a('/#staking',t('staking'),'pill')+a('#economics',t('economics'),'pill')+'</div>'
       return
     }
     if(status.failed)return notice(result,'retryText')
     if(extra!==undefined)return notice(result,'invalid')
     if(['blocks','validators'].includes(route)&&(!arg||/^[1-9]\d{0,14}$/.test(arg))){
       if(route==='blocks')return await loadBlocks(result,status.height,Number(arg||0),signal)
       return await loadValidators(result,Number(arg||1),signal)
     }
     const path=parse(route,arg||'')
     if(!path||route==='auto')return notice(result,'invalid')
     const response=await get('/api/'+path,signal)
     result.innerHTML=records(route,response)
   }catch(e){if(!signal.aborted)notice(result,e.mismatch?'conflict':'error')}
   finally{refresh.disabled=false}
 }
 refresh.onclick=run
 await run()
}
