'use strict';
const C = 'ltb-v5a';
const F = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'store.js',
  'manifest.webmanifest',
  'data/ltb_index.json',
  'fonts/barlow-latin-500-normal.woff2',
  'fonts/barlow-latin-700-normal.woff2',
  'fonts/barlow-latin-700-italic.woff2',
  'fonts/barlow-latin-800-italic.woff2',
  'img/kopf.svg',
  'img/kopffigur-2x.webp',
  'img/kopffigur-3x.webp',
  'icons/apple-touch-icon-180.png',
  'icons/favicon-16.png',
  'icons/favicon-32.png',
  'icons/favicon.ico',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(C)
      .then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== C).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Cover von Inducks nicht anfassen
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(r => {
        if (r.ok) {
          const cl = r.clone();
          caches.open(C).then(c => c.put(req, cl));
        }
        return r;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
