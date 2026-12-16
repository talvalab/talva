// The loopback server injects an exact public file allowlist and a build-specific cache key.
const CACHE='talva-wallet-shell-@DIGEST@';
const SHELL=/* @ASSETS@ */[];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith('talva-wallet-shell-')&&key!==CACHE)await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||!SHELL.includes(url.pathname))return;
  event.respondWith((async()=>{
    const shell=await caches.open(CACHE);
    return await shell.match(url.pathname)??fetch(request);
  })());
});
