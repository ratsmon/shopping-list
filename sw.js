const V = 'sl-v14';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'i18n.js', 'categories.js', 'config.js', 'icon.svg', 'icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(x => new Request(x, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.endsWith('supabase.co')) return;
  // network first, fall back to cache (so updates land fast, offline still opens)
  e.respondWith((u.origin === location.origin ? fetch(u.href, { cache: 'no-cache' }) : fetch(e.request)).then(r => { if (r.ok && (u.origin === location.origin || u.hostname === 'esm.sh')) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
