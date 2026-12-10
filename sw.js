/* Bump the version whenever a file in the offline map changes. */
const scope = self.registration.scope;
const prefix = `parking-spot-map:${scope}:`;
const cacheName = `${prefix}v2`;
const url = path => new URL(path, scope).href;
const entry = url('index.html');
const pages = new Set([scope, entry]);
const assets = new Set([
  'index.html', 'style.css?v=7', 'data.js?v=6', 'router.js', 'app.js?v=15',
  'map.png', 'offline.js?v=2', 'manifest.webmanifest',
  'icons/parking.svg', 'icons/parking-192.png', 'icons/parking-512.png'
].map(url));

self.addEventListener('install', event => {
  // All or nothing: never replace a working map with an incomplete download.
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    Array.from(assets, href => new Request(href, { cache: 'reload', redirect: 'error' }))
  )));
});

self.addEventListener('activate', event => {
  // Let open tabs finish using the previous version before this worker activates.
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const target = new URL(request.url);
  let key = target.href;
  if (request.mode === 'navigate' && pages.has(target.origin + target.pathname)) {
    // Route bookmarks share the shell. app.js reads the original URL's query.
    key = entry;
  }
  if (!assets.has(key)) return;
  event.respondWith(caches.match(key, { cacheName }).then(hit => hit || fetch(request)));
});
