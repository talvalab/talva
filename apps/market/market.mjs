import {siteLink} from '/sites.mjs'
import {read,E,icon,home,syncThemeImages} from '/ui.mjs'
import {sample,checkSnapshot,decimal,units,depth,preview} from './model.mjs'

const $=id=>document.getElementById(id)
const market='Market', paper='Paper trading'
const buy='Buy',sell='Sell'
const price='Price', quantity='Quantity'
const login='Connect test wallet'
const orders='Open orders', trades='Fills'
const balances='Balances'
const sideName=side=>side==='buy'?buy:sell
const root=document.documentElement
root.lang='en'
root.dataset.theme=(read('theme')??(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'))==='dark'?'dark':'light'
document.title=market+' · TALVA'
let snapshot=sample, online=false, busy=false, side='buy', chart='depth', tab='orders', pending=null
function save(key,value){try{localStorage.setItem('talva.ui.'+key,value)}catch{}}
$('app').innerHTML=`
<header><div class="wrap bar">
 ${home}
 <nav class="network" aria-label="Network">
  <a href="${siteLink('/market/')}" aria-current="page">Market</a>
  <a href="${siteLink('/explorer/')}">TalvaScan</a>
  <a href="${siteLink('/#docs')}">Docs ${icon('out',13)}</a>
 </nav>
 <div class="tools">
 <button id="theme" aria-label="Theme"></button>
 <button id="account" class="solid" disabled>${login}</button>
 </div>
</div></header>
<main class="wrap">
 <div class="notice"><strong>${paper}</strong><span>Simulated liquidity. No real funds, token transfers or network fees.</span></div>
 <div class="intro">
  <div class="instrument"><img alt="" src="/brand/coin.svg" width="38" height="38"><h1>TLV <span>/</span> TTUSD</h1><span class="label">Spot</span></div>
  <div class="stats" id="stats"></div>
  <div class="connection"><span id="state"></span><button id="refresh" aria-label="Refresh"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 5v6h-6m6 0A9 9 0 1 0 19 18"/></svg></button></div>
 </div>
 <nav class="jump" aria-label="Trading desk">
  <a href="#graph">Chart</a><a href="#ladder">Book</a><a href="#ticket">Ticket</a><a href="#activity">Activity</a>
 </nav>
 <div class="grid">
  <section class="chart" id="graph">
   <div class="heading"><h2 id="chart-title">Market depth</h2><div class="switch">
   <button id="depth">Depth</button><button id="history">Price</button></div></div>
   <div id="plot"></div>
  </section>
  <section class="book" id="ladder">
   <div class="heading"><h2>Order book</h2><span class="small muted">Select a price</span></div>
   <div class="pair muted small"><span>${price} · TTUSD</span><span>${quantity} · TLV</span></div>
   <div id="book"></div>
  </section>
  <section class="ticket" id="ticket">
   <div class="heading"><h2>Order ticket</h2><span class="label">${paper}</span></div>
   <div class="switch sides"><button id="buy">↗ ${buy}</button><button id="sell">↘ ${sell}</button></div>
   <label>Order type
    <select id="kind" aria-describedby="hint"><option value="limit">Limit</option>
    <option value="ioc">Immediate or cancel (IOC)</option></select>
   </label>
   <p class="small muted" id="hint"></p>
   <label><span id="priceLabel"></span><span class="field"><input id="price" inputmode="decimal" maxlength="19" value="1.01" autocomplete="off"><span>TTUSD</span></span></label>
   <label>${quantity}<span class="field"><input id="quantity" inputmode="decimal" maxlength="19" value="10" autocomplete="off"><span>TLV</span></span></label>
   <div id="quote" aria-live="polite"></div>
   <button id="review" class="solid full" disabled>${login}</button>
  </section>
  <section class="activity" id="activity">
   <div class="tabs"><button id="orders">${orders}</button><button id="trades">${trades}</button><button id="balances">${balances}</button></div>
   <div id="rows"></div>
  </section>
 </div>
 <div id="status" role="status"></div>
 <footer>TTUSD is a test unit, not USDT. Prices are not market quotes. <a href="${siteLink('/#docs')}">Documentation ↗</a>
 <a href="https://github.com/talvalab/talva/blob/main/docs/handbook/10-market.md" rel="noreferrer noopener" target="_blank">Market guide · GitHub ↗</a></footer>
</main>
<dialog id="modal" aria-labelledby="dialog-title">
 <div class="heading"><h2 id="dialog-title"></h2><button id="close" aria-label="Close">${icon('close')}</button></div>
 <p id="summary"></p>
 <p>1. From the repository, start the disposable paper wallet. Keep the same terminal open for all orders.</p>
 <code id="command"></code>
 <p>2. Paste this challenge in the terminal. Check the origin and terms, then type APPROVE only if they match.</p>
 <textarea id="challenge" aria-label="Challenge" rows="2" readonly spellcheck="false"></textarea>
 <button class="outline" id="copy">Copy challenge</button>
 <label>3. Paste the TPP1 proof only. Never enter a private key or seed.
 <textarea id="proof" rows="2" autocomplete="off" spellcheck="false" placeholder="TPP1.…" maxlength="7100"></textarea></label>
 <p role="alert" id="error"></p>
 <button class="solid full" id="confirm" disabled>Confirm simulation</button>
</dialog>`

function theme(){
 syncThemeImages()
 const dark=root.dataset.theme==='dark'
 $('theme').innerHTML=icon(dark?'sun':'moon')
 $('theme').setAttribute('aria-label',dark?'Use light theme':'Use dark theme')
}
$('theme').onclick=()=>{root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';save('theme',root.dataset.theme);theme()}
theme()
const pressed=(id,value)=>$(id).setAttribute('aria-pressed',String(value))
const row=(label,value)=>`<div class="pair"><span>${label}</span><b>${E(value)}</b></div>`
const blank=message=>`<div class="empty">${message}</div>`

function plot(){
 const active=chart==='depth'
 pressed('depth',active);pressed('history',!active)
 $('chart-title').textContent=active?'Market depth':'Fill prices'
 const {trades}=snapshot
 const svg=(description,body)=>`<svg width="100%" height="100%" viewBox="0 0 520 210" preserveAspectRatio="none" role="img" aria-label="${description}">
  <defs>${['bid','ask'].map(id=>`<linearGradient id="${id}-fade" x1="0%" x2="0%" y1="0%" y2="100%" class="${id}">
   <stop offset="0%" stop-color="currentColor" stop-opacity=".32"/><stop offset="100%" stop-color="currentColor" stop-opacity=".055"/>
  </linearGradient>`).join('')}</defs>
  <path d="M0 1H520 M0 52H520 M0 104H520 M0 156H520 M0 208H520 M130 0V210 M260 0V210 M390 0V210"
    stroke="var(--hair)" stroke-dasharray="3 4" fill="none"/>${body}</svg>`
 const path=(d,area,id='bid')=>`<path d="${d} ${area}Z" fill="url(#${id}-fade)"/>
  <path class="${id}" d="${d}" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" fill="none"/>`
 if(active) {
   const {left,right,peak}=depth(snapshot)
   if(!peak){$('plot').innerHTML=blank('No liquidity');return}
   const lo=left.at(-1)?.price??right[0].price, hi=right.at(-1)?.price??left[0].price
   const x=p=>lo===hi?260:12+Number((p-lo)*496n/(hi-lo))
   const curve=(points,id)=>{
     if(!points.length) return ''
     const edge=id==='ask'?520:0
     let d=`M${x(points[0].price)} 208`
     for(const point of points) d+=` H${x(point.price)}V${208-Number(point.sum*207n/peak)}`
     return path(d+` H${edge}`,'V208',id)
   }
   const bids=left.at(-1)?.sum??0n, asks=right.at(-1)?.sum??0n
   const share=Number(bids*1000n/(bids+asks))
   const split=`<div class="liquidity">
    <div class="pair"><span class="bid">Bids <b>${decimal(bids)}</b></span><span class="ask">Asks <b>${decimal(asks)}</b></span></div>
    <svg aria-hidden="true" width="100%" height="5"><rect width="100%" height="5" class="ask" fill="currentColor"/>
    <rect width="${share/10}%" height="5" class="bid" fill="currentColor"/></svg></div>`
   $('plot').innerHTML=split+
     `<div class="pair small muted"><span>Cumulative size · TLV</span><span>Price · TTUSD</span></div>
     <div class="graph-area">
       <div class="scale">${[4n,3n,2n,1n,0n].map(n=>`<span>${decimal(peak*n/4n)}</span>`).join('')}</div>
       <div>${svg('Cumulative TLV depth by price',curve(left,'bid')+curve(right,'ask'))}
       <div class="pair axis">${lo===hi?`<span>${decimal(lo)}</span>`:[0n,1n,2n,3n,4n].map(n=>`<span>${decimal(lo+(hi-lo)*n/4n)}</span>`).join('')}</div></div>
     </div>`
 } else {
   const history=trades.slice(0,64).reverse().map(t=>units(t.price))
   if(history.length<2){$('plot').innerHTML=blank('A price line appears after two simulated fills.');return}
   const lo=history.reduce((a,b)=>a<b?a:b),hi=history.reduce((a,b)=>a>b?a:b)
   const d=history.map((p,i)=>`${i?'L':'M'}${i*520/(history.length-1)} ${hi===lo?104:200-Number((p-lo)*190n/(hi-lo))}`).join(' ')
   $('plot').innerHTML=`<div class="pair small muted"><span>Fill range</span><span>${decimal(lo)} – ${decimal(hi)} TTUSD</span></div>`+
     svg(history.length+' fills',path(d,'V208 H0'))+
     `<div class="pair axis"><span>${decimal(history[0])}</span><span>${history.length} · fills</span><span>${decimal(history.at(-1))}</span></div>`
 }
}
for(const id of ['depth','history']) $(id).onclick=()=>{chart=id;plot()}

function orderBook(){
 const {bids,asks}=snapshot
 const peak=[...bids,...asks].reduce((m,r)=>units(r.quantity)>m?units(r.quantity):m,1n)
 const levels=(rows,orderSide)=>rows.map(r=>{
   const width=Number(units(r.quantity)*100n/peak)
   return `<button class="level pair" aria-label="Set ${orderSide} price to ${E(r.price)} TTUSD, ${E(r.quantity)} TLV at this level" data-price="${E(r.price)}" data-side="${orderSide}">
   <svg class="bar-bg" aria-hidden="true" width="${width}%" height="100%"><rect width="100%" height="100%" fill="currentColor"/></svg>
   <span>${orderSide==='buy'?'↘':'↗'} ${E(r.price)}</span><span>${E(r.quantity)}</span></button>`
 }).join('')||blank('—')
 const spread=asks.length&&bids.length?decimal(units(asks[0].price)-units(bids[0].price))+' TTUSD':'—'
 $('book').innerHTML=levels(asks.slice(0,6).reverse(),'buy')+row('Spread',spread)+levels(bids.slice(0,6),'sell')
}
$('book').onclick=e=>{
 const button=e.target.closest('[data-price]')
 if(button){side=button.dataset.side;$('price').value=button.dataset.price;ticket()
   if(matchMedia('(max-width:760px)').matches) $('ticket').scrollIntoView({block:'start'})
 }
}

function terms(){
 return {side,type:$('kind').value,price:$('price').value.trim(),quantity:$('quantity').value.trim()}
}
function ticket(){
 const t=terms(), isBuy=side==='buy', asset=isBuy?'TTUSD':'TLV'
 pressed('buy',isBuy);pressed('sell',!isBuy)
 $('priceLabel').textContent=isBuy?'Maximum price':'Minimum price'
 $('hint').textContent=t.type==='limit'?'Unfilled quantity stays open until cancelled.':'Unfilled quantity expires immediately.'
 let warning='',text=''
 try{
  const q=preview(snapshot,t)
  if(!q.sufficient) warning='Insufficient available balance.'
  else if(q.selfTrade) warning='Cannot match your own order.'
  else if(q.full) warning='Cancel an open order first.'
  else text=row('Est. fill',q.filled+' TLV')+
   row(isBuy?'Est. cost':'Est. proceeds',q.total+' TTUSD')+
   (t.type==='limit'?row('To rest',q.resting+' TLV'):row('To expire',q.expires+' TLV'))+
   row('Fee',snapshot.feeBps+'%')
 }catch{warning='Enter positive amounts up to 9999999.99 with at most two decimal places.'}
 $('quote').innerHTML=(snapshot.account?row('Available',snapshot.balances[asset].available+' '+asset):'')+
   (warning?`<p>${warning}</p>`:text)
 $('review').textContent=!online?'Read only':snapshot.account?'Review · '+sideName(side)+' TLV':login
 $('review').disabled=!online||busy||!!(snapshot.account&&warning)
}
for(const id of ['buy','sell']) $(id).onclick=()=>{
 side=id
 const best=(id==='buy'?snapshot.asks:snapshot.bids)[0]
 if(best) $('price').value=best.price
 ticket()
}
for(const id of ['kind','quantity','price']) $(id).oninput=ticket

const cancel='Cancel'
function activity(){
 for(const id of ['orders','trades','balances']) pressed(id,tab===id)
 const rows=$('rows')
 if(!snapshot.account){rows.innerHTML=blank('Connect a disposable wallet to start a paper session.');return}
 if(tab==='balances'){
   rows.innerHTML=['TLV','TTUSD'].map(asset=>`<div class="balance"><b>${asset}</b>${row('Available',snapshot.balances[asset].available)}${row('Locked',snapshot.balances[asset].locked)}</div>`).join('')
   return
 }
 const list=snapshot[tab]
 if(!list.length){rows.innerHTML=blank(tab==='orders'?'No open orders.':'No fills yet.');return}
 rows.innerHTML=list.map(r=>`<div class="entry"><b>${sideName(r.side)} · ${E(r.id)}</b><span>${E(r.remaining??r.quantity)} TLV @ ${E(r.price)} TTUSD</span>${tab==='orders'?`<button class="outline" data-cancel="${E(r.id)}">${cancel}</button>`:''}</div>`).join('')
}
for(const id of ['orders','trades','balances']) $(id).onclick=()=>{tab=id;activity()}
$('rows').onclick=e=>{
 const button=e.target.closest('[data-cancel]')
 if(button) challenge('cancel',{id:button.dataset.cancel})
}

function render(){
 const stat=(label,value)=>`<div><span class="small muted">${label}</span><b>${E(value??'—')}</b></div>`
 $('stats').innerHTML=stat('Best bid',snapshot.bids[0]?.price)+stat('Best ask',snapshot.asks[0]?.price)+stat('Last fill',snapshot.trades[0]?.price)+stat('Open orders',snapshot.account?snapshot.orders.length:'—')
 $('state').textContent=!online?'Offline sample':snapshot.account?snapshot.account.slice(0,8)+'…'+snapshot.account.slice(-5):'Sample book'
 $('state').title=snapshot.account||''
 $('state').dataset.online=String(online)
 $('account').textContent=snapshot.account?'Disconnect':login
 $('account').disabled=busy||!online
 $('refresh').disabled=busy
 plot();orderBook();ticket();activity()
}
async function api(path,body){
 const res=await fetch('/api/market/'+path,{mode:'same-origin',credentials:'same-origin',redirect:'error',
    cache:'no-store',signal:AbortSignal.timeout(8000),
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
 if(!res.ok)throw Error(String(res.status))
 return res.json()
}
const rejected='Not confirmed. Refresh to check the session before trying again.'
const status=text=>{$('status').textContent=text}
async function run(task){
 if(busy) return
 busy=true;status('')
 $('account').disabled=$('refresh').disabled=$('review').disabled=$('confirm').disabled=true
 try{ await task() }
 catch(e){
   const msg=e.message==='429'?'Wait a moment, then retry.':rejected
   status(msg)
   if($('modal').open) $('error').textContent=msg
 } finally {busy=false;render()}
}
function refresh(){
 return run(async()=>{
   try{snapshot=checkSnapshot(await api('snapshot'));online=true}
   catch{snapshot=sample;online=false;status('Service unavailable. Read-only sample.')}
 })
}
$('refresh').onclick=refresh
$('account').onclick=()=>snapshot.account?
  (confirm('Disconnect and discard this paper session?')&&run(async()=>{snapshot=checkSnapshot(await api('logout',{}))})):
  challenge('login',{})
$('review').onclick=()=>snapshot.account?challenge('order',terms()):challenge('login',{})
const copyLabel=$('copy').textContent
function challenge(action,terms){
 if(!online||pending) return
 return run(async()=>{
   const {challenge}=await api('challenge',{action,terms})
   if(typeof challenge!=='string'||!/^TPM1\.[A-Za-z0-9_-]+$/.test(challenge)) throw Error()
   pending={challenge,action}
   $('dialog-title').textContent=action==='login'?login:action==='cancel'?cancel:sideName(terms.side)+' TLV'
   $('summary').textContent=paper+' · '+(action==='login'?'Temporary session. No spending permission.':
     action==='cancel'?cancel+' '+terms.id:terms.type.toUpperCase()+' · '+terms.quantity+' TLV @ '+terms.price+' TTUSD')
   $('command').textContent='node services/market/paper-wallet.mjs '+location.origin
   $('challenge').value=challenge
   $('error').textContent=$('proof').value=''
   $('copy').textContent=copyLabel
   $('modal').showModal()
 })
}
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('challenge').value);$('copy').textContent='Copied'}
 catch{$('challenge').select();$('copy').textContent='Copy selected text'}
}
$('modal').onclose=()=>{pending=null;$('proof').value=$('challenge').value=''}
$('close').onclick=()=>$('modal').close()
$('modal').oncancel=e=>{if(busy)e.preventDefault()}
const validProof=()=>/^TPP1\.[A-Za-z0-9_-]{7015}$/.test($('proof').value.trim())
$('proof').oninput=()=>{
 $('confirm').disabled=busy||!validProof()
 $('error').textContent=$('proof').value&&!validProof()?'A complete TPP1 proof is required.':''
}
$('confirm').onclick=()=>{
 if(!pending||!validProof()||busy) return
 const {challenge,action}=pending, proof=$('proof').value.trim()
 $('proof').value=''
 run(async()=>{
   $('close').disabled=true
   try{
     const data=checkSnapshot(await api('confirm',{challenge,proof}))
     snapshot=data
     tab=action==='login'?'balances':data.receipt?.status==='filled'?'trades':'orders'
     $('modal').close()
     const r=data.receipt
     status(r?paper+' · '+r.id+' · Filled: '+r.filled+' TLV · '+cancel+': '+r.cancelled+' TLV · '+'Open: '+r.remaining+' TLV':'Paper wallet connected.')
   }finally{$('close').disabled=false}
 })
}
render()
refresh()
