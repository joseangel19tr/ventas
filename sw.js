
const CACHE_NAME = 'jyj-pos-v3';
const urlsToCache = [
  './',
  './index.html',
  './styles.css',
  './script.js',
  './manifest.json',
  './icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true })
      .then(response => {
        if (response) return response;
        return fetch(event.request).then(networkResponse => {
          // Guardar en caché solo respuestas válidas del mismo origen
          if (networkResponse && networkResponse.ok && new URL(event.request.url).origin === self.location.origin) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {});
          }
          return networkResponse;
        }).catch(() => {
          // Sin red y sin caché: devolver index para navegación
          if (event.request.mode === 'navigate') return caches.match('./index.html');
          return new Response('Sin conexión', { status: 503 });
        });
      })
  );
});
