// Authenticate both directions. A process listening on the companion port cannot
// harvest the pairing code or replace the displayed address with its own.
export const endpoint='http://127.0.0.1:19463';
export async function mac(secret, domain, raw){
  if(!/^[0-9a-f]{32}$/.test(secret))throw Error('Invalid session');
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode(domain+'\n'+raw));
  return [...new Uint8Array(sig)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function exchange(secret, action={}){
  const nonce=crypto.randomUUID();
  const body=JSON.stringify({nonce,...action});
  const response=await fetch(endpoint+'/wallet',{
    method:'POST',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json','X-Talva':await mac(secret,'request',body)},body
  });
  if(!response.ok||!(Number(response.headers.get('Content-Length'))<=4096))throw Error();
  const raw=await response.text();
  if(raw.length>4096||await mac(secret,nonce,raw)!==response.headers.get('X-Talva'))throw Error();
  return JSON.parse(raw);
}
