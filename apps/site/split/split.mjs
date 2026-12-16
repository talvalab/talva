import {allocation,format,digest,makePlan,MAX_FEE,breakEven} from './model.mjs'
import {settleRound} from './work.mjs'
import {linkHeader} from '/sites.mjs'

const $=id=>document.getElementById(id)
const node=(tag,cls,text)=>{
  const n=document.createElement(tag)
  n.className=cls
  if(text!==undefined)n.textContent=text
  return n
}
linkHeader()
function theme(value){
  document.documentElement.dataset.theme=value
  $('wordmark').src='/brand/talva-lockup'+(value==='dark'?'-inverse':'')+'.svg'
}
let pref
try{pref=localStorage.getItem('talva.ui.theme')}catch{}
theme(pref==='dark'||(!pref&&matchMedia('(prefers-color-scheme:dark)').matches)?'dark':'light')
$('theme').onclick=()=>{
  const value=document.documentElement.dataset.theme==='dark'?'light':'dark'
  theme(value)
  try{localStorage.setItem('talva.ui.theme',value)}catch{}
}

let mode='work',rows=[],receipt=null,revision=0,checked=null
const sessionMatch=/^#session=([a-f0-9]{64})$/.exec(location.hash)
if(sessionMatch)history.replaceState(null,'',location.pathname)
const tabs=Array.from(document.querySelectorAll('[data-mode]'))
const empty=()=>({address:'',value:''})
const fields={exact:'Amount',equal:'Amount',work:'Work shares',percent:'Percentage'}
const units={exact:'TLV',equal:'TLV',work:'shares',percent:'%'}
const example=['50','30','20']
function fillExample(){
  receipt=null
  rows=example.map((s,i)=>({address:'',value:mode==='exact'?['6','3.6','2.4'][i]:s}))
  $('budget').value='12'
  render()
}
function reset(){
  receipt=null
  rows=[empty(),empty()]
  $('budget').value=''
  render()
}
function detach(){
  if(receipt){
    receipt=null
    for(const r of rows) r.value=''
  }
}
function changeMode(m){
  if(m===mode)return
  let result
  try{result=allocation(mode,$('budget').value,rows)}catch{}
  if(result)$('budget').value=format(result.total)
  detach()
  mode=m
  for(const [i,r] of rows.entries()){
    if(mode==='exact'&&result)r.value=format(result.shares[i])
    else if(mode==='percent')r.value=format(Math.floor(10000/rows.length)+(i<10000%rows.length?1:0),2)
    else r.value=mode==='work'?'1':''
  }
  render()
}
for(const b of tabs)b.onclick=()=>changeMode(b.dataset.mode)
$('sample').onclick=fillExample
$('clear').onclick=reset
$('add').onclick=()=>{
  if(rows.length>=8||receipt)return
  rows.push(empty())
  render()
  $('rows').lastChild.querySelector('input').focus()
}
$('budget').oninput=update
$('cost').oninput=estimate
function estimate(){
  if(mode!=='work')return
  const fields=Object.fromEntries(['watts','hours','tariff','other','price'].map(id=>[id,$(id).value.trim()]))
  const out=$('estimate')
  if(!fields.watts||!fields.hours||!fields.tariff){
    out.textContent='Enter power, hours and your electricity rate to estimate costs.'
    return
  }
  try{
    const reward=allocation(mode,$('budget').value,rows).shares[Number($('worker').value)]
    const {cost,threshold,net}=breakEven(reward,fields)
    out.textContent=format(reward)+' TLV · Cost '+format(cost,6)+' GEL · Break-even '+format(threshold,6)+' GEL/TLV'+
      (net===null?'':' · Scenario net '+(net<0n?'−'+format(-net,6):format(net,6))+' GEL')
  }catch(e){out.textContent=e.message}
}
function render(){
  for(const b of tabs)b.setAttribute('aria-pressed',String(mode===b.dataset.mode))
  $('work').hidden=mode!=='work'
  $('cost').hidden=mode!=='work'
  const worker=$('worker').selectedIndex
  $('worker').replaceChildren(...rows.map((_,i)=>new Option('Worker '+(i+1),String(i))))
  $('worker').selectedIndex=worker>=0&&worker<rows.length?worker:0
  $('budgetBox').hidden=mode==='exact'
  $('budget').readOnly=!!receipt
  $('verified').textContent=receipt?'Checked · '+receipt.count+' shares':'Share calculator'
  $('proofNote').textContent=receipt?'Round '+receipt.commitment:'Use accepted shares of equal difficulty. Typed counts are estimates.'
  if(receipt?.inclusion){
    const {matched,address}=receipt.inclusion
    $('proofNote').textContent+=' · Included all '+matched+' reported shares for '+address
  }
  $('count').textContent=rows.length+' / 8'
  $('add').disabled=rows.length>=8||!!receipt
  $('rows').replaceChildren()
  rows.forEach((row,i)=>{
    const line=node('div','line c'+i)
    const field=node('input','address')
    field.setAttribute('aria-label','Address '+(i+1))
    field.placeholder='tlvdev1…'
    field.spellcheck=false;field.autocomplete='off';field.autocapitalize='none'
    field.value=row.address
    field.maxLength=100
    field.readOnly=!!receipt||!!sessionMatch
    field.oninput=()=>{row.address=field.value.trim();update()}
    const group=node('div','units')
    const value=node('input','')
    value.setAttribute('aria-label',fields[mode]+' '+(i+1))
    value.readOnly=mode==='equal'||!!receipt
    value.value=row.value
    value.maxLength=mode==='work'?12:38
    value.inputMode=mode==='work'?'numeric':'decimal'
    value.autocomplete='off'
    value.placeholder='0'
    value.oninput=()=>{row.value=value.value;update()}
    group.append(value,node('small','',units[mode]))
    const remove=node('button','icon remove','×')
    remove.setAttribute('aria-label','Remove recipient '+(i+1))
    remove.disabled=rows.length<=2||!!receipt||!!sessionMatch
    remove.onclick=()=>{rows.splice(i,1);render()}
    line.append(node('span','index',String(i+1).padStart(2,'0')),field,group,remove)
    $('rows').append(line)
  })
  update()
}
function paint(result){
  $('legend').replaceChildren()
  $('segments').replaceChildren()
  const total=result?format(result.total):'—'
  $('total').textContent=total
  $('total').classList.toggle('long',total.length>6)
  $('max').textContent=result?format(result.total+BigInt(MAX_FEE))+' TLV':'—'
  let start=0
  for(const [i,row] of rows.entries()){
    const out=result?format(result.shares[i]):'—'
    if(mode==='equal')$('rows').children[i].querySelector('.units input').value=out
    const item=node('div','item c'+i)
    item.append(node('span','dotrow',(mode==='work'?'Worker ':'Recipient ')+(i+1)),node('strong','',out+' TLV'))
    $('legend').append(item)
    if(result){
      // Only chart geometry uses approximate numbers. Money stays in atlv.
      const span=Number(result.shares[i]*1000000n/result.total)/10000
      const segment=document.createElementNS('http://www.w3.org/2000/svg','circle')
      const attributes={cx:100,cy:100,r:87,fill:'none',class:'c'+i,stroke:'var(--stripe)','stroke-width':15,
        pathLength:100,'stroke-dasharray':Math.max(0,span-Math.min(.78,span/5))+' 100','stroke-dashoffset':-start}
      for(const [k,v] of Object.entries(attributes))segment.setAttribute(k,String(v))
      $('segments').append(segment)
      start+=span
    }
  }
}
async function update(){
  const current=++revision
  estimate()
  checked=null
  $('review').disabled=true
  $('action').textContent=mode==='work'&&!receipt?'Review estimate':'Review split'
  $('badge').textContent=receipt?'Proofs checked':mode==='work'?'Estimate':'Preview'
  $('hint').textContent=mode==='work'&&!receipt?'Calculate here, then import a round to verify proofs. No funds move in the browser.':'Use distinct registered TLV addresses. The local CLI checks registration before submitting.'
  if(sessionMatch)$('hint').textContent='Three fixed test accounts · 20 TLV maximum · Review before signing.'
  $('error').textContent=''
  let result
  try{result=allocation(mode,$('budget').value,rows)}catch(e){
    paint(null)
    if($('budget').value||mode==='exact')$('error').textContent=e.message
    return
  }
  paint(result)
  if(mode==='work'&&!receipt&&rows.every(r=>!r.address)){
    checked={estimate:result}
    $('review').disabled=false
    $('hint').textContent='Import a proof file to check a round. No funds move in the browser.'
    return
  }
  if(rows.some(r=>!r.address)){
    $('hint').textContent='Enter full devnet addresses to review, or verify a work round. Examples use no real accounts.'
    if(mode!=='work')$('hint').textContent='Add a registered devnet address for every recipient before reviewing.'
    return
  }
  try{
    const plan=await makePlan(mode,$('budget').value,rows)
    const text=JSON.stringify(plan),hash=await digest(text)
    if(current!==revision)return
    if(receipt&&hash!==receipt.planHash)throw Error('Checked plan changed. Import the round again.')
    checked={plan,text,hash}
    $('review').disabled=false
  }catch(e){if(current===revision)$('error').textContent=e.message}
}
$('review').onclick=()=>{
  if(!checked)return
  const {plan,hash,estimate}=checked
  $('details').replaceChildren()
  $('stamp').hidden=!!estimate
  $('checkTitle').textContent=mode==='work'&&!receipt?'Work estimate':'Review split'
  if(estimate){
    const count=estimate.weights.reduce((sum,n)=>sum+n,0n)
    $('reviewInfo').textContent=String(count)+' equal-difficulty shares. Rounding ties use the full registered address once a round is verified.'
    for(const [i,n] of estimate.shares.entries()){
      const block=node('article','between')
      block.append(node('span','','Worker '+(i+1)+' · '+estimate.weights[i]+' shares'),node('strong','',format(n)+' TLV'))
      $('details').append(block)
    }
    $('exact').textContent=format(estimate.total)+' TLV'
    $('warning').textContent='Unverified counts cannot authorize a payout. Select Verify round to check the actual file.'
    $('download').hidden=true
    $('check').showModal()
    return
  }
  for(const [i,row] of plan.recipients.entries()){
    const block=node('article','')
    block.append(node('strong','',(i+1)+' · '+format(row.atlv)+' TLV'),node('code','',row.address))
    $('details').append(block)
  }
  $('reviewInfo').textContent='Check every address and amount before using the local runner. One atomic call on talva-devnet-1.'
  $('exact').textContent=format(plan.totalAtlv)+' TLV'
  $('fingerprint').textContent=hash
  const previewOnly=mode==='work'&&!receipt
  $('warning').textContent=previewOnly?'Typed shares are only estimates. Use Verify round with a proof file before a work payout.':
    receipt?'For work payouts use the original file with --round and its pinned fingerprint. This keeps the round-level duplicate check.':
    'This file contains public addresses and amounts. It cannot sign or move funds.'
  $('download').hidden=previewOnly||!!receipt
  if(receipt){
    $('details').append(node('code','', 'node contracts/consumer/split.mjs --round round.json '+receipt.commitment))
  }
  $('check').showModal()
}
$('download').onclick=()=>{
  if(!checked||mode==='work'||!$('check').open)return
  const url=URL.createObjectURL(new Blob([checked.text+'\n'],{type:'application/json'}))
  const link=node('a','')
  link.href=url;link.download='split.json';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close()
$('import').onclick=()=>{
  $('pin').value='';$('file').value='';$('report').value='';$('fileError').textContent=''
  $('round').showModal()
}
let attempt=0
$('round').onclose=()=>{++attempt;$('verify').disabled=false}
$('verify').onclick=async()=>{
  const id=++attempt
  $('verify').disabled=true
  try{
    const file=$('file').files[0]
    if(!file||file.size>150000)throw Error('Choose a public round file up to 150 KB.')
    const pin=$('pin').value.trim()
    const report=$('report').files[0]
    if(report&&report.size>150000)throw Error('Choose a worker report up to 150 KB.')
    const result=await settleRound(await file.text(),pin,await report?.text())
    if(id!==attempt||!$('round').open)return
    receipt=result;rows=receipt.rows.map(row=>({...row}))
    $('budget').value=receipt.budget
    $('round').close()
    render()
  }catch(e){if(id===attempt)$('fileError').textContent=e instanceof SyntaxError?'Invalid round file.':e.message}
  finally{if(id===attempt)$('verify').disabled=false}
}

if(sessionMatch){
  const {connect}=await import('./session.mjs')
  await connect(sessionMatch[1],{
    initialize:addresses=>{
      mode='percent'
      rows=addresses.map((address,i)=>({address,value:example[i]}))
      $('budget').value='9'
      render()
    },
    current:()=>checked
  })
}else fillExample()
