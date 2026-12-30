// sw.js: makes the app open with no signal (parking garage, job site, dead zone).
// Change VERSION whenever you edit a file, so phones fetch the new copy.
const VERSION = 'nitya-6';
const SHELL = ['./', 'manifest.webmanifest', 'src/app.css', ...['lamejs.js', 'lenis.min.js', 'three.min.js'].map(f => `src/vendor/${f}`),
  ...['app', 'classics', 'cloud', 'config', 'covers', 'days', 'dom', 'drive', 'dupes', 'engine', 'films', 'folders', 'google', 'halo', 'library', 'names', 'pack', 'picks', 'probe', 'scene', 'shelves', 'shrink', 'shrink-worker', 'stage', 'store', 'sync', 'tags', 'youtube', 'yt-view'].map(f => `src/${f}.js`),
  ...['radio', 'cassette', 'vinyl', 'horn'].map(f => `art/${f}.jpg`), 'icons/icon-96.png', 'icons/icon-192.png', 'fonts/anek-latin.woff2', 'fonts/anek-telugu.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (e.request.method !== 'GET' || (u.origin !== location.origin && !font)) return; // never touch YouTube or Google traffic
  if (e.request.headers.has('range')) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: e.request.mode === 'navigate' });
    const net = fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request.mode === 'navigate' ? './' : e.request, r.clone()); return r; });
    if (e.request.mode === 'navigate') return net.catch(() => hit || c.match('./')); // page: newest first
    if (hit) { net.catch(() => {}); return hit; } return net;                          // files: instant, refreshed behind the scenes
  }));
});
