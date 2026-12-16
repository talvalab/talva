import {linkHeader} from '/sites.mjs'
linkHeader()
const el = id => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => document.documentElement.dataset.theme=dark.matches?'dark':'light';
theme();
dark.addEventListener('change',theme);
const issue = el('issue'), submit=el('submit'), ch=el('ch'), result=el('result');
let ready=false;
const hex=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
async function api(endpoint,input) {
  const options={redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)};
  if (input) Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Talva-Pass':'v1'},body:JSON.stringify(input)});
  const reply=await fetch('/api/talva-pass/'+endpoint,options);
  if(!reply.ok) throw Error('request could not be verified');
  return reply.json();
}
function render(details) {
  const entries=[
    ['Pinned genesis',details.genesis],['Pass contract',details.collection],
    ['Item ID',details.tokenId],['Guest wallet',details.user],['Expires after block',details.validThroughHeight],
    ['App scope',details.appScope],['Deployment receipt',details.deployTx],['Item receipt',details.mintTx],['Grant receipt',details.grantTx],
  ];
  for(const [label,value] of entries){
    const dt=document.createElement('dt'), dd=document.createElement('dd');
    dt.textContent=label; dd.textContent=String(value); el('details').append(dt,dd);
  }
  el('details').hidden=false;
}
try {
  const details=await api('info');
  if (details.network!=='talva-devnet-1' || details.chainId!==771811 ||
    ![details.genesis,details.user,details.deployTx,details.mintTx,details.grantTx].every(hex) ||
    !/^0x[a-f0-9]{40}$/.test(details.collection) || !/^0x[a-f0-9]{64}$/.test(details.appScope) ||
    typeof details.tokenId!=='string' || !/^[1-9][0-9]*$/.test(details.tokenId) ||
    !Number.isSafeInteger(details.validThroughHeight)) throw Error('Unexpected development session');
  render(details);
  el('status').textContent='One disposable local verifier session is available. The terminal requires explicit approval.';
  ready=true;
  issue.disabled=false;
} catch {
  el('launch').hidden=false;
  el('status').textContent='No live local Pass runner is connected. This page cannot issue a challenge or verify an entry.';
}
issue.addEventListener('click',async()=>{
  if (!ready || issue.disabled) return;
  issue.disabled=true;
  ch.hidden=true;
  result.textContent='Issuing challenge…';
  try {
    const out=await api('challenge',{});
    if (!/^0x[a-f0-9]{64}$/.test(out.challenge)) throw Error('Unexpected challenge');
    el('challenge').value=out.challenge;
    el('tx').value='';
    ch.hidden=false;
    result.textContent='Current challenge issued. It expires in three minutes.';
  } catch {
    result.textContent='Could not issue a challenge. Check the terminal and the grant expiry.';
  } finally {
    issue.disabled=false;
  }
});
el('verify').addEventListener('submit',async event=>{
  event.preventDefault();
  if (!ready || submit.disabled || issue.disabled || ch.hidden) return;
  submit.disabled=issue.disabled=true;
  const txId=el('tx').value;
  result.textContent='Checking the receipt on the pinned local node…';
  try {
    const out=await api('verify',{challenge:el('challenge').value,txId});
    if(out.status!=='verified' || out.txId!==txId || !Number.isSafeInteger(out.height)) throw Error('Unexpected receipt');
    result.textContent='Tournament entry verified at block '+out.height+'. Challenge consumed.';
    ch.hidden=true;
    el('challenge').value='';
    el('tx').value='';
  } catch {
    result.textContent='Receipt not verified. Check the exact transaction ID, challenge and unexpired grant.';
  } finally {
    submit.disabled=issue.disabled=false;
  }
});
