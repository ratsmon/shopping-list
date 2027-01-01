// App shell: served from cache first (instant start, works offline), refreshed in the background.
// Bump V on every deploy so the new shell is precached and open pages reload once.
const V = 'sl-v52';
const RT = 'sl-runtime'; // supabase-js from esm.sh + fonts; kept across versions
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'i18n.js', 'categories.js', 'icons.js', 'itemicons.js', 'noto.js', 'same.js', 'config.js', 'icon.svg', 'icon-192.png', 'apple-touch-icon.png', 'favicon-32.png', 'manifest.webmanifest'];
const CDN = ['esm.sh', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(x => new Request(x, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== RT).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.hostname.endsWith('supabase.co')) return;
  const same = u.origin === location.origin;
  if (!same && !CDN.includes(u.hostname)) return;
  const cacheName = same ? V : RT;
  // network copy, saved for next time
  const net = fetch(same ? new Request(u.href, { cache: 'no-cache', credentials: 'same-origin' }) : req)
    .then(r => {
      if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(cacheName).then(x => x.put(same ? u.origin + u.pathname : req, c)); }
      return r;
    })
    .catch(() => null);
  e.respondWith((async () => {
    let hit = await caches.match(req, { ignoreSearch: same });
    if (!hit && req.mode === 'navigate') hit = await caches.match('index.html', { ignoreSearch: true });
    if (hit) { e.waitUntil(net); return hit; } // stale-while-revalidate
    return (await net) || Response.error();
  })());
});
