// Bundled with the split model, proof verifier, graphics and two public devnet records.
const samples=/* @samples */[]
const $=id=>document.getElementById(id)
const names=['Wallet','Staking','Vault','Partner']
const subtitles=['Available balance','Delegate for rewards','Long-term storage','Shared proceeds']
const icons=['wallet','layers','vault','users']
const presets=[50,25,15,10]
let selected=0,sample,verified,revision=0,masked=false
let routes=[...presets],draft=[...routes]
const dot=col=>'<span class="dot" style="background:'+col+'"></span>'
const line=(name,value,col)=>'<div class="line"><span>'+dot(col)+name+'</span><b>'+value+'</b></div>'
const info=(name,value)=>'<div class="infoRow"><span>'+name+'</span><b>'+value+'</b></div>'
const routeColor=i=>'var(--route'+i+')'
function fixed(n,precision=4,scale=18){
  const divisor=10n**BigInt(scale-precision)
  const rounded=((n<0n?-n:n)+divisor/2n)/divisor
  const s=String(rounded).padStart(precision+1,'0')
  return (n<0n?'−':'')+s.slice(0,-precision)+'.'+s.slice(-precision)
}
const earned=()=>BigInt(verified.plan.recipients[selected].atlv)
const ratio=n=>(100*n/verified.count).toFixed(2)+'%'
function modal(title,body,buttons=''){
  $('sheetTitle').textContent=title
  $('content').innerHTML=body
  $('buttons').innerHTML=buttons
  $('sheet').showModal()
}
$('close').onclick=()=>$('sheet').close()
$('about').onclick=()=>modal('About this demo',
  '<p>Explore two test payouts from separate disposable Talva networks. Each worker tried 7,500 hashes per round with the same 8-bit target. Choose any worker to view the split from their perspective.</p>'+
  '<p>The app checks the included proofs and compares the computed plan to the recorded plan hash. Only Worker 01 has an independent report in this demo. An offline replay cannot independently verify the ledger.</p>'+
  '<p>All network fees shown here belong to the original payout. Registration and deployment were charged separately. Splits, staking, vaults and cost estimates are illustrative. No wallet, background mining, live pricing or network access is used.</p>')
$('proof').onclick=()=>{
  const name=workerName(selected),row=verified.rows[selected],a=verified.inclusion
  const comparison=row.address===a.address?'Your saved report matches all '+a.matched+' submitted shares.':'There is no independent report for this worker. The recorded shares passed the difficulty check.'
  modal('Work proof',
    '<p class="positive">'+name+' · '+row.value+' valid shares</p><p>'+comparison+'</p>'+
    info('Attempts','7,500')+info('Share of work',ratio(row.value))+info('Reward',format(earned())+' TLV')+
    '<div class="receipt">Recipient<code>'+row.address+'</code></div>'+
    '<div class="receipt">Checked plan SHA-256<code>'+verified.planHash+'</code></div>'+
    '<div class="receipt">Recorded payout ID<code>'+sample.transaction+'</code></div>'+
    '<p>One test payout paid three workers. The sender paid '+number(Number(sample.feeAtlv))+' atlv in gas, plus separate setup costs. This offline check covers submitted work and allocation only.</p>')
}
function renderAmount(){
  $('reward').innerHTML=(masked?'••••••':fixed(earned()))+'<small>TLV</small>'
  $('mask').innerHTML=icon(masked?'hidden':'eye')
  $('mask').setAttribute('aria-label',masked?'Show reward':'Hide reward')
  $('workers').innerHTML=verified.rows.map((row,i)=>{
    const col=palette[(i-selected+3)%3]
    const value=BigInt(verified.plan.recipients[i].atlv)
    return '<button class="worker" data-worker="'+i+'" aria-pressed="'+(i===selected)+'"><span class="avatar" style="background:color-mix(in srgb,'+col+' 13%,transparent);color:'+(i===selected?'var(--accent)':i===(selected+1)%3?'var(--route1)':'var(--muted)')+'">'+icon('chip')+
      '</span><div><div class="name">'+workerName(i)+(i===selected?'<span class="me">You</span>':'')+'</div><small>'+row.value+' shares</small></div>'+
      '<div><strong>'+(masked?'••••':fixed(value))+' TLV</strong><small>'+ratio(row.value)+'</small></div></button>'
  }).join('')
}
$('mask').onclick=()=>{masked=!masked;renderAmount()}
function overview(){
  renderAmount()
  const n=verified.rows[selected].value
  $('accepted').textContent=n
  $('portion').textContent=ratio(n)
  $('budget').textContent=verified.budget+' TLV'
  $('allShares').textContent=verified.count+' shares'
  const count=routes.filter(Boolean).length
  $('routeCount').textContent=count+(count===1?' destination':' destinations')
  drawRing($('summaryRing'),routes,'100%','Allocated')
  $('summaryLegend').innerHTML=routes.map((p,i)=>line(names[i],p+'%',routeColor(i))).join('')
  drawChart()
}
$('workers').onclick=e=>{
  const b=e.target.closest('[data-worker]')
  if(!b)return
  selected=Number(b.dataset.worker)
  overview()
  $('workers').querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
for(const id of ['interval','cumulative'])$(id).onclick=()=>{
  intervalMode=id==='interval'
  for(const key of ['interval','cumulative'])$(key).setAttribute('aria-pressed',String(key===id))
  drawChart()
}
const observer=new ResizeObserver(drawChart)
observer.observe($('chart'))

function amounts(){
  const total=earned()
  const values=draft.map(p=>total*BigInt(p)/100n)
  let extra=Number(total-values.reduce((a,b)=>a+b))
  const order=draft.map((p,i)=>({i,left:Number(total*BigInt(p)%100n)})).sort((a,b)=>b.left-a.left||a.i-b.i)
  for(let i=0;i<extra;i++)values[order[i].i]++
  return values
}
function preview(){
  const total=draft.reduce((a,b)=>a+b,0)
  const valid=total===100
  $('balance').textContent=valid?'100% allocated':total<100?(100-total)+'% left to allocate':(total-100)+'% over budget'
  $('balance').classList.toggle('error',!valid)
  $('apply').disabled=!valid
  const rounded=valid?amounts():[]
  drawRing($('previewRing'),draft,valid?fixed(earned()):total+'%',valid?'TLV':'Allocated')
  $('previewRows').innerHTML=draft.map((p,i)=>line(names[i],valid?fixed(rounded[i])+' TLV':p+'%',routeColor(i))).join('')
}
function edit(values){
  draft=[...values]
  $('editor').innerHTML=names.map((name,i)=>'<div class="route"><div class="routeTitle">'+
    '<span class="routeIcon">'+icon(icons[i])+'</span><div><strong>'+name+'</strong><small>'+subtitles[i]+'</small></div>'+
    '<label class="valueBox"><input inputmode="numeric" maxlength="3" aria-label="'+name+' percent" value="'+draft[i]+'" id="v'+i+'">%</label></div>'+
    '<input id="r'+i+'" aria-label="'+name+' allocation" type="range" min="0" max="100" step="1" value="'+draft[i]+'" style="--fill:'+routeColor(i)+';--pct:'+draft[i]+'%"></div>').join('')
  for(const [i] of draft.entries()){
    const range=$('r'+i),v=$('v'+i)
    function change(e){
      const field=e.target
      draft[i]=Math.min(100,Number(field.value.replace(/[^0-9]/g,'')))
      range.value=draft[i]
      if(field!==v||v.value!=='')v.value=draft[i]
      range.style.setProperty('--pct',draft[i]+'%')
      preview()
    }
    v.oninput=range.oninput=change
    v.onblur=()=>{v.value=draft[i]}
    v.onfocus=()=>v.select()
  }
  preview()
}
$('reset').onclick=()=>edit(presets)
$('equalize').onclick=()=>edit([25,25,25,25])
$('apply').onclick=()=>{
  if(draft.reduce((a,b)=>a+b,0)!==100)return
  const exact=amounts()
  modal('Review split','<p>'+workerName(selected)+' · '+format(earned())+' test TLV</p><div class="previewRows">'+exact.map((p,i)=>line(names[i],format(p)+' TLV',routeColor(i))).join('')+
    '</div><p>This local allocation uses exact atomic units. The file contains no keys or payment instructions. Saving a split updates this session only.</p>',
    '<button class="link" id="export">'+icon('download')+'Export JSON</button><button class="primary" id="save">Save split</button>')
  $('save').onclick=()=>{
    routes=[...draft]
    $('sheet').close()
    location.hash='overview'
  }
  $('export').onclick=()=>{
    const data={format:'talva-mining-scenario/1',simulation:true,round:verified.commitment,worker:workerName(selected),totalAtlv:String(earned()),
      allocation:exact.map((p,i)=>({destination:names[i],percent:draft[i],atlv:String(p)}))}
    const a=document.createElement('a')
    a.download='talva-scenario.json'
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }
}
const factors=['watts','hours','tariff','other','price']
function costs(){
  const price=Number($('price').value)
  $('priceValue').textContent=(price/100).toFixed(2)+' GEL'
  $('price').style.setProperty('--pct',price+'%')
  const params=Object.fromEntries(factors.map(k=>[k,$(k).value.trim()]))
  params.price=(price/100).toFixed(2)
  try{
    const {cost,threshold,net}=breakEven(earned(),params)
    const income=cost+net
    const fraction=Number(income*10000n/(income+cost||1n))/100
    const money=n=>fixed(n,2,6)+' GEL'
    const nearZero=net!==0n&&net<5000n&&net> -5000n
    const netText=nearZero?(net>0n?'+':'−')+format(net<0n?-net:net,6):(net>0n?'+':'')+fixed(net,2,6)
    $('result').innerHTML='<div class="outcome"><span class="small">Estimated net</span><strong class="'+(net<0?'warn':'')+'">'+netText+' <small>GEL</small></strong>'+
      '<div class="meter"><div style="width:'+fraction+'%"></div></div><div class="between small"><span>Revenue</span><span>Costs</span></div></div>'+
      info('Test reward',fixed(earned())+' TLV')+info('Gross revenue',money(income))+info('Total costs',money(cost))+
      '<div class="threshold">Break-even price<strong>'+format(threshold,6)+' GEL / TLV</strong></div>'
  }catch(error){$('result').textContent=error.message}
}
for(const field of factors)$(field).oninput=costs
$('defaults').onclick=()=>{for(const k of factors)$(k).value=$(k).defaultValue;costs()}
const titles={overview:'Mining overview',split:'Reward split',costs:'Cost calculator'}
function route(){
  if(!verified)return
  const key=location.hash.slice(1)
  const page=Object.hasOwn(titles,key)?key:'overview'
  if($('sheet').open)$('sheet').close()
  $('title').textContent=titles[page]
  document.title=titles[page]+' · Talva Mining'
  for(const id of Object.keys(titles))$('panel-'+id).hidden=id!==page
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+page)a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
  for(const el of document.querySelectorAll('.workerName'))el.textContent=workerName(selected)
  if(page==='overview')overview()
  else if(page==='split')edit(routes)
  else costs()
  window.scrollTo(0,0)
}
async function loadRound(){
  const token=++revision
  $('loading').textContent='Checking recorded work…'
  const record=samples[Number($('round').value)]
  $('loading').hidden=false
  verified=null
  for(const id of Object.keys(titles))$('panel-'+id).hidden=true
  try{
    const checked=await settleRound(JSON.stringify(record.round),record.report.commitment,JSON.stringify(record.report))
    if(checked.planHash!==record.planHash)throw Error('Recorded plan mismatch.')
    if(token!==revision)return
    sample=record
    verified=checked
    $('loading').hidden=true
    route()
  }catch{
    $('loading').textContent='Unable to verify this round. Open the original file in an up-to-date browser with Web Crypto enabled.'
  }
}
$('round').onchange=loadRound
$('theme').onclick=()=>{
  const light=document.documentElement.dataset.theme==='dark'
  document.documentElement.dataset.theme=light?'light':'dark'
  $('theme').innerHTML=icon(light?'moon':'sun')
}
for(const i of document.querySelectorAll('i[data-icon]'))i.outerHTML=icon(i.dataset.icon)
window.addEventListener('hashchange',route)
document.addEventListener('click',e=>{
  const link=e.target.closest('a[href^="#"]')
  if(link&&link.hash===location.hash){e.preventDefault();window.scrollTo(0,0)}
})
drawMesh($('mesh'))
loadRound()
