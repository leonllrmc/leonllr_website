// Offline first: the app always opens from the copy saved on the device, whatever the network does.
// Once it is open the page asks for a check, and a changed site replaces the whole copy in one go.
const CACHE = 'spellbook-v11'; // no need to bump it when files change, only add new files to the list
const FILES = ['./','index.html','style.css','app.js','print.js','spells.json.gz','fflate.js','LICENSES.txt','manifest.json','icon-192.png','icon-512.png','font-400.woff2','font-700.woff2'];
const URLS = new Set(FILES.map(f => new URL(f, registration.scope).pathname));

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('spellbook-') && n !== CACHE).map(n => caches.delete(n)))).then(() => clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !URLS.has(url.pathname)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(url.pathname)).then(saved => saved || fetch(e.request))); // ?v=... is ignored
});

const same = (a, b) => a.byteLength === b.byteLength && (a = new Uint8Array(a), b = new Uint8Array(b), a.every((x, i) => x === b[i]));
async function update() {
  const cache = await caches.open(CACHE);
  const fresh = await Promise.all(FILES.map(f => fetch(f, {cache: 'no-cache', signal: AbortSignal.timeout(60000)})));
  if (fresh.some(r => !r.ok || r.redirected)) return false; // server error, deploy in progress or Wi-Fi login page: keep the copy
  const changed = await Promise.all(fresh.map(async (r, i) => {
    const old = await cache.match(FILES[i]);
    return !old || !same(await old.arrayBuffer(), await r.clone().arrayBuffer());
  }));
  if (!changed.includes(true)) return false;
  await Promise.all(fresh.map((r, i) => cache.put(FILES[i], r)));
  return true;
}
let running = null;
self.addEventListener('message', e => {
  if (e.data !== 'check') return;
  running ||= update().catch(() => false).finally(() => running = null);
  e.waitUntil(running.then(changed => changed && e.source.postMessage('updated')));
});
