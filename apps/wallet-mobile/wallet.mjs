import {accountQuery,balanceSnapshot,example,inspectRequest,paymentRequest} from './model.mjs';
import {create} from './qr.mjs';

const $=id=>document.getElementById(id);
const views=['receive','inspect','balance'],fields=['destination','amount','uri','account','pin'];
let revision=0,lookup,request='';
function reset(){
  revision++;
  lookup?.abort();
  lookup=undefined;
  $('lookup').disabled=false;
  $('output').hidden=$('copy').hidden=$('qr').hidden=true;
  $('qr').width=0;
  $('copy').textContent='Copy URI';
  for(const id of ['kind','total','detail','note','message'])$(id).textContent='';
  request='';
}
function clear(){
  reset();
  for(const id of fields)$(id).value='';
}
function theme(dark){
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('logo').src=dark?'/talva-lockup-inverse.svg':'/talva-lockup.svg';
  document.querySelector('meta[name="theme-color"]').content=dark?'#101010':'#f7f7f8';
}
function state(){
  $('connection').textContent=navigator.onLine?'Local tools':'Offline';
  if(!navigator.onLine&&!$('balance').hidden){
    reset();
    $('message').textContent='Reconnect to the pinned devnet to check a balance.';
  }
}
function changeView(id){
  reset();
  for(const view of views)$(view).hidden=view!==id;
  for(const control of document.querySelectorAll('nav button'))
    control.setAttribute('aria-pressed',String(control.dataset.view===id));
  state();
}
function display(title,amount,data,note){
  $('kind').textContent=title;
  $('total').textContent=amount+' TLV';
  $('detail').textContent=data;
  $('note').textContent=note;
  $('output').hidden=false;
  $('output').scrollIntoView({block:'nearest'});
}
function draw(text){
  const {modules}=create(text,{errorCorrectionLevel:'M'});
  const pad=4,scale=8,size=(modules.size+2*pad)*scale;
  const canvas=$('qr');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,size,size);
  ctx.fillStyle='#000';
  for(let y=0;y<modules.size;y++)for(let x=0;x<modules.size;x++)
    if(modules.get(y,x))ctx.fillRect((x+pad)*scale,(y+pad)*scale,scale,scale);
  canvas.hidden=false;
}
function action(button,fn){
  $(button).onclick=async()=>{
    reset();
    const id=revision;
    try{await fn(id)}
    catch(e){
      if(id===revision){
        reset();
        $('message').textContent=e.message;
      }
    }
  };
}
action('sample',async id=>{
  const address=await example();
  if(id!==revision)return;
  $('destination').value=address;
  $('amount').value='1.25';
});
action('generate',async id=>{
  const uri=await paymentRequest($('destination').value.trim(),$('amount').value.trim());
  const {amount,address}=await inspectRequest(uri);
  const sample=address===await example();
  if(id!==revision)return;
  draw(uri);
  request=uri;
  $('copy').hidden=false;
  display('Payment request',amount,uri,sample?'Example address only. Do not pay this request.':
    'Check the full address and network. This code does not confirm registration or payment.');
});
action('decode',async id=>{
  const {amount,address,atlv}=await inspectRequest($('uri').value);
  if(id!==revision)return;
  display('Request details',amount,address,atlv+' atlv · Address checksum matches. Verify the recipient and devnet separately.');
});
action('lookup',async id=>{
  if(!navigator.onLine)throw Error('Reconnect to the pinned devnet to check a balance.');
  const query=await accountQuery($('account').value.trim(),$('pin').value.trim());
  if(id!==revision)return;
  lookup=new AbortController();
  $('lookup').disabled=true;
  let res;
  try{
    res=await fetch('/api/balance',{method:'POST',headers:{'Content-Type':'application/json','X-Talva-View':'1'},
      body:JSON.stringify(query),cache:'no-store',redirect:'error',credentials:'omit',
      signal:AbortSignal.any([lookup.signal,AbortSignal.timeout(15000)])});
  }catch{throw Error('The local balance adapter is unavailable. Check your connection.')}
  if(res.status===503)throw Error('Balance is disabled. Start the local companion with a trusted TALVA_GENESIS.');
  if(res.status===400)throw Error('The trusted genesis does not match the local companion.');
  if(!res.ok)throw Error('Could not verify the local network and account. No balance displayed.');
  const result=balanceSnapshot(query,await res.json());
  if(id!==revision)return;
  $('lookup').disabled=false;
  display('Observed balance',result.tlv,query.address,'Node height '+result.height+' · Read just now. Refresh for a new observation.');
});
$('copy').onclick=async()=>{
  if(!request)return;
  const id=revision;
  try{await navigator.clipboard.writeText(request);if(id===revision)$('copy').textContent='Copied'}
  catch{if(id===revision)$('note').textContent='Clipboard unavailable. Select the URI to copy it.'}
};
$('clear').onclick=clear;
$('theme').onclick=()=>theme(document.documentElement.dataset.theme!=='dark');
for(const id of fields)$(id).oninput=reset;
for(const control of document.querySelectorAll('nav button'))control.onclick=()=>changeView(control.dataset.view);
for(const event of ['online','offline'])window.addEventListener(event,state);
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',clear);
clear();
state();
theme(matchMedia('(prefers-color-scheme: dark)').matches);
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('/worker.js',{scope:'/'}).then(()=>navigator.serviceWorker.ready)
    .then(()=>{$('ready').textContent='Offline tools ready'})
    .catch(()=>{$('ready').textContent='Offline cache unavailable'});
}else $('ready').textContent='Offline cache unavailable';
