// SR10 Digital Showroom — lightweight offline cache for same-origin static assets.
// Bump VERSION whenever published assets change so returning visitors get the new build.
const VERSION='27';
const CACHE='sr10-showroom-'+VERSION;
const BASE=new URL('./',self.location.href).pathname;
const INDEX=new URL('./index.html',self.location.href).href;

self.addEventListener('install',event=>{
  self.skipWaiting();
  // Keep a small shell fallback so the showroom can open offline before anything else is cached.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.add(new Request(INDEX,{cache:'reload'}))).catch(()=>{}));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith('sr10-showroom-')&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

// The page tells us which resources it actually loaded; warming these into Cache Storage
// makes the next visit instant without eagerly downloading the other quality tier.
self.addEventListener('message',event=>{
  const data=event.data;
  if(!data||data.type!=='cache-urls'||!Array.isArray(data.urls))return;
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    let stored=0;
    for(const raw of data.urls){
      try{
        const url=new URL(raw,self.location.href);
        if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE))continue;
        url.hash='';
        if(!await cache.match(url.href)){
          // Only copy resources already present in the browser's HTTP cache. This warms
          // Cache Storage without downloading anything a second time after the first render.
          const response=await fetch(new Request(url.href,{cache:'only-if-cached',mode:'same-origin'}));
          if(response.ok){await cache.put(url.href,response);stored++;}
        }
      }catch(error){/* one missing optional resource must not stop the rest */}
    }
    if(event.ports&&event.ports[0])event.ports[0].postMessage({stored});
  })());
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(BASE))return;

  // Pages stay network-first so new releases appear immediately; cached pages are the offline fallback.
  if(request.mode==='navigate'){
    event.respondWith((async()=>{
      try{
        const response=await fetch(request);
        if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});}
        return response;
      }catch(error){
        const cached=await caches.match(request);
        if(cached)return cached;
        const fallback=await caches.match(INDEX);
        if(fallback)return fallback;
        throw error;
      }
    })());
    return;
  }

  // Versioned models, textures, scripts and styles are cache-first once stored.
  event.respondWith((async()=>{
    const cached=await caches.match(request);
    if(cached)return cached;
    const response=await fetch(request);
    if(response.ok&&response.type==='basic'){
      const copy=response.clone();
      caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});
    }
    return response;
  })());
});
