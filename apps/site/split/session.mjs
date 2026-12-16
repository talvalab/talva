import {format} from './model.mjs'

const $=id=>document.getElementById(id)
function make(tag,text,cls=''){
  const el=document.createElement(tag)
  el.textContent=text
  el.className=cls
  return el
}

// Only the opt-in, single-payment process exposes these endpoints.
export async function connect(token,{initialize,current}){
  const heading=document.querySelector('.heading p')
  const layout=document.querySelector('.layout')
  const header=document.querySelector('header nav')
  header.hidden=true
  $('home').removeAttribute('href')
  $('how').hidden=true
  for(const el of [$('add'),$('sample'),$('clear'),document.querySelector('[data-mode="work"]')])el.hidden=true
  document.querySelector('.modes').classList.add('sessionModes')
  document.querySelector('.kicker').textContent='Talva Wallet / Disposable session'
  $('check').querySelector('.kicker').textContent='Review / Devnet'
  $('download').hidden=true
  const confirm=make('button','Sign & send test TLV','primary')
  confirm.id='confirmSplit'
  $('check').append(confirm)
  let pending=null,sending=false,info
  async function post(action,raw='{}'){
    const response=await fetch('/private/'+action,{method:'POST',headers:{
      'content-type':'application/json','authorization':'Bearer '+token
    },credentials:'omit',redirect:'error',signal:AbortSignal.timeout(75000),body:raw})
    if(!response.ok)throw Error('Session request declined')
    return response.json()
  }
  const outcome=make('section','','payOutcome')
  outcome.hidden=true
  outcome.setAttribute('aria-live','polite')
  layout.after(outcome)
  function status(state){
    layout.hidden=true
    outcome.hidden=false
    const paid=state.phase==='observed'
    const title=paid?'Payment observed on four validators':state.phase==='stopped'?'Stopped before submission':'Check payment status'
    document.querySelector('h1').textContent=title
    heading.textContent=paid?'The four local nodes agree on the receipt, sender debit and recipient credits.':
      'Do not repeat this payment. Check the local journal and receipt before taking further action.'
    outcome.replaceChildren()
    if(paid){
      const payment=state.payment
      outcome.append(make('h2',payment.principalTLV+' TLV · '+payment.recipients.length+' recipients'),
        make('p','One fee of '+payment.feeAtlv+' atlv · Block '+payment.height))
      for(const row of payment.recipients)outcome.append(make('article',format(row.atlv)+' TLV'),make('code',row.address))
    }
    if(state.txId&&/^[0-9a-f]{64}$/.test(state.txId)){
      const scan=make('a','View receipt in TalvaScan','primary')
      scan.id='scanReceipt'
      scan.href='/explorer/#tx/'+state.txId
      scan.target='_blank'
      scan.rel='noopener noreferrer'
      outcome.append(make('article','Transaction'),make('code',state.txId),scan)
    }
    if(!paid){
      const refresh=make('button','Refresh status','text')
      refresh.onclick=async()=>{try{status(await post('status'))}catch{refresh.textContent='Session unavailable. Check the terminal.'}}
      outcome.append(refresh)
    }
    window.scrollTo(0,0)
  }
  const reply=record=>JSON.stringify({review:record.review,hash:record.hash})
  const original=$('review').onclick
  $('review').onclick=async()=>{
    const view=current()
    if(!view||pending||sending)return
    layout.inert=true
    try{
      const data=await post('prepare',view.text)
      if(data.phase!=='review'||data.hash!==view.hash||JSON.stringify(data.plan)!==view.text||current()!==view)throw Error()
      pending=data
      original()
      $('download').hidden=true
      $('reviewInfo').textContent='Confirm each recipient. This signs one test payout from the disposable SDK wallet.'
      $('details').prepend(make('code','Sender '+info.sender),make('code','Genesis '+info.genesis),make('code','SplitPay '+info.contract))
      $('warning').textContent='Setup already cost '+info.setupFee+' atlv across four registrations and deployment. Approval expires after two minutes.'
    }catch{
      status({phase:'unknown'})
    }
  }
  $('check').onclose=async()=>{
    if(!pending||sending)return
    const data=pending
    pending=null
    try{
      await post('cancel',reply(data))
      layout.inert=false
    }catch{status({phase:'unknown'})}
  }
  confirm.onclick=async()=>{
    if(!pending||sending||pending.hash!==current()?.hash)return
    sending=true
    confirm.disabled=true
    confirm.textContent='Checking four nodes…'
    $('check').querySelector('[data-close]').disabled=true
    $('check').oncancel=e=>e.preventDefault()
    const data=pending
    pending=null
    try{status(await post('confirm',reply(data)))}
    catch{
      try{status(await post('status'))}catch{status({phase:'unknown'})}
    }finally{$('check').close()}
  }
  try{
    const state=await post('status')
    info=state.info
    if(state.phase!=='ready')return status(state)
    initialize(info.roster)
    heading.textContent='Disposable wallet · '+info.balance+' test TLV available · One payout per session'
  }catch{
    layout.hidden=true
    heading.textContent='This private session is unavailable. Open the original local terminal link.'
  }
}
