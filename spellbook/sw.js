const CACHE = 'spellbook-v10'; // bump after changing any file
const FILES = ['./','index.html','style.css','app.js','print.js','spells.json','LICENSES.txt','manifest.json','icon-192.png','icon-512.png','font-400.woff2','font-700.woff2'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('spellbook-') && n !== CACHE).map(n => caches.delete(n)))).then(() => clients.claim())));
// network first so updates show at once, cache when offline
self.addEventListener('fetch', e => e.respondWith(fetch(e.request, {cache: 'no-cache'}).catch(() => caches.match(e.request, {ignoreSearch: true}))));
