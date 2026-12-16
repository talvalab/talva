// An address is untrusted page data, not proof of control. There is no signing provider.
export async function validAddress(address){
  if(typeof address!=='string'||!/^tlvdev1[0-9a-f]{74}$/.test(address))return false;
  const bytes=new TextEncoder().encode(address.slice(0,71));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash,0,5),b=>b.toString(16).padStart(2,'0')).join('')===address.slice(71);
}
export function receiveOnce({signal}={}){
  return new Promise((resolve,reject)=>{
    if(window!==window.top||!isSecureContext||signal?.aborted)return reject(Error('requires a visible secure top-level window'));
    const origin=location.origin;
    const timer=setTimeout(cancel,60000);
    function cleanup(){
      clearTimeout(timer);window.removeEventListener('message',listen);
      signal?.removeEventListener('abort',cancel);
    }
    function cancel(){cleanup();reject(Error('connection cancelled or expired'))}
    async function listen(e){
      if(e.source!==window||e.origin!==origin||document.hidden||
        e.data?.type!=='talva:public-address'||e.data.network!=='talva-devnet-1')return;
      const address=e.data.address;
      if(await validAddress(address)){cleanup();resolve(address)}
    }
    signal?.addEventListener('abort',cancel,{once:true});
    window.addEventListener('message',listen);
  });
}
