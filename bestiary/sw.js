const C='bestiary-v1';
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(async c=>{
  await c.addAll(['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png']);
  await c.add('bestiary.json.gz').catch(()=>c.add('bestiary.json'));
}).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys()
  .then(k=>Promise.all(k.filter(x=>x.startsWith('bestiary-')&&x!==C).map(x=>caches.delete(x))))
  .then(()=>self.clients.claim())));
// answer from the cache, refresh it in the background
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||(u.origin!==location.origin&&!/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)))return;
  const cache=caches.open(C);
  const net=cache.then(c=>fetch(e.request).then(async r=>{if(r.ok||r.type==='opaque')await c.put(e.request,r.clone());return r}));
  e.waitUntil(net.catch(()=>{}));
  e.respondWith(cache.then(c=>c.match(e.request,{ignoreSearch:true})).then(hit=>hit||net));
});
