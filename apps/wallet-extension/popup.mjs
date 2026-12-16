import {exchange} from './auth.mjs';
const $=id=>document.getElementById(id);
const messages={
  copied:'Address copied.',
  shared:'Shared once.',
  denied:'Not shared. Check the site and native pairing.',
  offline:'No verified connection. Check session, node and genesis. If sending, check the receipt before retrying.',
  rejected:'Check address, balance and node. Refresh for a new request.',
  reviewState:'Check the exact amount and recipient in your terminal. Refresh here afterwards.',
  submitting:'Waiting for a receipt. Refresh shortly.',
  success:'Transfer confirmed by local node.',
  reverted:'Transfer reverted. Check the receipt.',
  cancelled:'Not submitted.',
  unknown:'Status unknown. Check the receipt. Do not retry.'
};
const saved=await chrome.storage.session.get(['session','theme']);
let connected=!!saved.session,key=saved.session,ticket='',busy=false;
function note(k){
  // Copy/share feedback must never replace a pending or uncertain receipt warning.
  const target=k==='copied'?'copy-status':['shared','denied'].includes(k)?'share-status':'status';
  $(target).dataset.state=k;
  $(target).textContent=messages[k]??'';
}
if(saved.theme)document.documentElement.style.colorScheme=saved.theme;
$('identifier').textContent=chrome.runtime.id;
$('theme').onclick=()=>{
  const css=document.documentElement.style;
  css.colorScheme=(css.colorScheme|| (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))==='dark'?'light':'dark';
  chrome.storage.session.set({theme:css.colorScheme});
};
function inbound(show){
  $('inbound').hidden=!show;$('outbound').hidden=show;
  $('receive').setAttribute('aria-pressed',String(show));
  $('send').setAttribute('aria-pressed',String(!show));
  $('copy-status').textContent='';
}
$('receive').onclick=()=>inbound(true);
$('send').onclick=()=>{inbound(false);$('to').focus()};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('address').textContent);note('copied')}
  catch{const range=document.createRange();range.selectNodeContents($('address'));getSelection().removeAllRanges();getSelection().addRange(range)}
};
$('forget').onclick=async()=>{await chrome.storage.session.remove('session');location.reload()};
async function sync(action){
  if(busy)return;
  busy=true; ticket='';
  $('copy-status').textContent='';
  for(const b of ['refresh','review','forget'])$(b).disabled=true;
  try{
    const data=await exchange(key,action);
    if(data.state==='rejected'){note('rejected');return}
    if(action){
      if(data.state!=='review')throw Error();
      $('outbound').reset();inbound(true);$('hash').hidden=true;note('reviewState');return;
    }
    if(!/^tlvdev1[0-9a-f]{74}$/.test(data.address)||!/^[a-f0-9]{64}$/.test(data.genesis))throw Error();
    await chrome.storage.session.set({session:key});connected=true;
    $('code').value='';$('link').hidden=true;$('home').hidden=false;
    $('address').textContent=data.address;$('amount').textContent=data.tlv;
    $('height').textContent='#'+data.height;$('fee').textContent=data.fee+' TLV';
    $('pin').textContent=data.genesis.slice(0,8)+'…'+data.genesis.slice(-8);$('pin').title=data.genesis;
    $('hash').hidden=!data.hash;$('hash').textContent=data.hash||'';
    ticket=data.ticket;
    if(!ticket)inbound(true);
    note(data.state==='review'?'reviewState':data.state);
  }catch{$('home').hidden=true;$('link').hidden=false;note('offline')}
  finally{
    busy=false;$('forget').hidden=!connected;
    $('refresh').disabled=$('forget').disabled=false;$('review').disabled=$('send').disabled=!ticket;
  }
}
$('pair').onsubmit=e=>{e.preventDefault();if(e.isTrusted&&!busy){key=$('code').value;sync()}};
$('refresh').onclick=()=>sync();
$('outbound').onsubmit=e=>{
  e.preventDefault();
  if(e.isTrusted&&ticket&&!busy)sync({ticket,to:$('to').value,amount:$('value').value});
};
if(key)sync();
async function openShare(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!tab.url)return;
  const url=new URL(tab.url);
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port))return;
  if(url.username||url.password)return;
  const origin=url.origin,id=tab.id;
  $('origin').textContent=origin;
  $('share').disabled=false;
  $('share').onclick=async event=>{
    if(!event.isTrusted||$('share').disabled)return;
    $('share').disabled=true;
    try{note(await chrome.runtime.sendMessage({id,origin})?'shared':'denied')}
    catch{note('denied')}
  };
}
openShare().catch(()=>note('denied'));
