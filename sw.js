// sw.js: makes the app open with no signal (parking garage, job site, dead zone), and brings in new versions by itself.
//
// HOW AN UPDATE REACHES YOUR PHONE, with nothing to delete or add again:
//   1. The phone looks at this file whenever you open or come back to the app. VERSION changed? Then there is a new app.
//   2. It downloads every file of the new version into its own box (a cache), while the old version keeps running.
//   3. Only when all of them have arrived does the new box replace the old one. src/update.js then restarts the app at a quiet moment.
// The app always runs from ONE box, so old and new files never mix. Your songs, likes and sign-in live elsewhere and are not touched.
//
// Raise VERSION here AND in src/config.js whenever you change a file.
const VERSION = 'nitya-7';
const SHELL = ['./', 'manifest.webmanifest', 'src/app.css', ...['lamejs.js', 'lenis.min.js', 'three.min.js'].map(f => `src/vendor/${f}`),
  ...['app', 'cards', 'cassette', 'classics', 'cloud', 'config', 'covers', 'day', 'days', 'dom', 'drive', 'dupes', 'engine', 'feel', 'films', 'folders', 'google', 'home', 'lib-view', 'library', 'names', 'orbit', 'pack', 'picks', 'probe', 'scene', 'shrink', 'shrink-worker', 'skies', 'stage', 'store', 'sync', 'tags', 'update', 'youtube', 'yt-view'].map(f => `src/${f}.js`),
  'icons/icon-96.png', 'icons/icon-192.png', 'fonts/anek-latin.woff2', 'fonts/anek-telugu.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'version') e.source.postMessage({ version: VERSION }); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname), page = e.request.mode === 'navigate';
  if (e.request.method !== 'GET' || (u.origin !== location.origin && !font)) return; // never touch YouTube or Google traffic
  if (e.request.headers.has('range')) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION), app = page && u.href.split(/[?#]/)[0].replace(/index\.html$/, '') === self.registration.scope;
    const hit = await c.match(app ? './' : e.request, { ignoreSearch: true }); if (hit) return hit;
    try { const r = await fetch(e.request); if (!page && (r.ok || r.type === 'opaque')) c.put(e.request, r.clone()); return r; } catch (x) { if (page) return c.match('./'); throw x; }
  })());
});
