// App shell cache (network-first for the shell so updates arrive; API calls are never cached here).
const CACHE = 'dubtracker-v797-1';
const SHELL = ['./', './index.html', './style.css', './app.js?v=7971', './iconpick.js?v=7971', './data/iconset.json', './icons.js', './extra.js', './v77.js', './v78.js', './v79.js', './v791.js', './v793.js', './merge.js', './data/arcs.js', './data/ept-ids.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-180.png'].concat(["adultswim", "amazonvideo", "appletv", "bilibili", "crunchyroll", "disneyplus", "funimation", "hidive", "hoopla", "hulu", "max", "netflix", "paramountplus", "peacock", "plex", "plutotv", "primevideo", "retrocrush", "roku", "tubi", "youtube"].map(s => './icons/svc/' + s + '.webp'));
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/data/ept/')) return;   // episode-title files: the page keeps them in IndexedDB
  if (u.pathname.includes('/icons/')) { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(x => { const c = x.clone(); caches.open(CACHE).then(y => y.put(e.request, c)); return x; }))); return; }   // logos/icons: cache-first
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
self.addEventListener('notificationclick', e => { e.notification.close(); const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => { for (const w of ws) if ('focus' in w) { w.navigate(url).catch(() => {}); return w.focus(); } return clients.openWindow(url); })); });
