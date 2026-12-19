'use strict';

const base = new URL(self.registration.scope);
const cachePrefix = `b2-location-pilot:${base.pathname}:`;
const cacheName = `${cachePrefix}2`;
const page = new URL('index.html', base).href;
const assets = ['./index.html', './pilot.js?v=2', './pilot.css', '../map.png', '../data.js?v=7', '../router.js']
  .map(path => new URL(path, base).href);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isPilotNavigation = request.mode === 'navigate' && url.origin === base.origin &&
    (url.pathname === base.pathname || url.pathname === new URL(page).pathname);
  if (!isPilotNavigation && !assets.includes(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (isPilotNavigation) {
      try {
        return await fetch(request);
      } catch {
        return await cache.match(page) || Response.error();
      }
    }
    return await cache.match(request) || fetch(request);
  })());
});
