// Offline support. Network first (so a new version shows up right away), falling back to the saved copy when offline or slow.
// The engine never changes under the same file name, so it is served from the saved copy.
const CACHE = 'chesscoach-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'coach.js', 'store.js', 'sources.js', 'engine.js', 'openings.json', 'manifest.webmanifest', 'lib/chess.js',
  'engine/stockfish-19-lite-single.js', 'engine/stockfish-19-lite-single.wasm', 'icons/logo.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['w', 'b'].flatMap(c => [...'KQRBNP'].map(p => `pieces/${c}${p}.svg`))];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('chesscoach-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = () => cache.match(r, { ignoreSearch: true });
    if (/\/(engine|pieces)\//.test(u.pathname)) { const c = await saved(); if (c) return c; }
    const net = fetch(r, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(r, res.clone()); return res; });
    try { const slow = new Promise(ok => setTimeout(ok, 4000)); return await Promise.race([net, slow.then(async () => (await saved()) || net)]); }
    catch (err) { const c = (await saved()) || (r.mode === 'navigate' && (await cache.match('index.html'))); if (c) return c; throw err; }
  })());
});
