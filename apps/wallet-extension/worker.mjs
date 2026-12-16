async function active(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab?.id||!tab.url)throw Error();
  const url=new URL(tab.url);
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port))throw Error();
  if(url.username||url.password)throw Error();
  return {id:tab.id,origin:url.origin};
}

async function connect({id,origin}){
      const current=await active();
      if(current.id!==id||current.origin!==origin)throw Error();
      const [{result,documentId}]=await chrome.scripting.executeScript({
        target:{tabId:id,frameIds:[0]},func:()=>location.origin});
      if(result!==origin||!documentId)throw Error();
      const nonce=crypto.randomUUID().replaceAll('-',''), expiry=Math.floor(Date.now()/1000)+55;
      const answer=await chrome.runtime.sendNativeMessage('org.talva.devlink','v1|'+nonce+'|'+expiry+'|'+origin);
      const prefix='v1|'+nonce+'|'+origin+'|';
      if(!answer?.startsWith(prefix)||Date.now()>=expiry*1000)throw Error();
      const address=answer.slice(prefix.length);
      if(!/^tlvdev1[a-f0-9]{74}$/.test(address))throw Error();
      const again=await active();
      if(again.id!==id||again.origin!==origin)throw Error();
      const [shared]=await chrome.scripting.executeScript({
        target:{tabId:id,documentIds:[documentId]},args:[origin,address],
        func:(site,address)=>{
          if(window.top!==window||location.origin!==site||document.hidden)return false;
          window.postMessage({type:'talva:public-address',network:'talva-devnet-1',address},site);return true;
        }});
      if(shared.result!==true)throw Error();

  return true;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('popup.html')||sender.tab)return false;
  connect(msg).then(reply,()=>reply(false));return true;
});
