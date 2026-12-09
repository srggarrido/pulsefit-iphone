const SHELL_CACHE = 'pulsefit-standalone-v3';
const GIF_CACHE = 'pulsefit-gifs-v1';
const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './exercises-data.js',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== GIF_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // GIFs: persistent cache-first so shell updates never wipe offline animations
  if (url.pathname.includes('/gifs/')) {
    event.respondWith(
      caches.open(GIF_CACHE).then((gifCache) =>
        gifCache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res.ok) {
              gifCache.put(req, res.clone());
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // App shell: cache-first with background refresh (100% reliable in airplane mode)
  event.respondWith(
    caches.open(SHELL_CACHE).then((shellCache) =>
      shellCache.match(req).then((cached) => {
        const networkFetch = fetch(req).then((res) => {
          if (res.ok) {
            shellCache.put(req, res.clone());
          }
          return res;
        }).catch(() => cached);
        return cached || networkFetch;
      })
    )
  );
});
