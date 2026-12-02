const APP_CACHE = 'cet6-app-v1';
const AUDIO_CACHE = 'cet6-audio-v1';
const APP_SHELL = [
  './',
  './index.html',
  './playbook.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for local MP3 audio assets
  if (url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // Network-first with cache fallback for HTML / manifest / icons
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CACHE_AUDIO_LIST' && Array.isArray(data.urls)) {
    const client = event.source;
    const urls = data.urls;
    event.waitUntil((async () => {
      const cache = await caches.open(AUDIO_CACHE);
      let done = 0;
      const total = urls.length;
      const batchSize = 6;
      for (let i = 0; i < total; i += batchSize) {
        const batch = urls.slice(i, i + batchSize);
        await Promise.all(batch.map(async (u) => {
          try {
            const hit = await cache.match(u);
            if (!hit) {
              const res = await fetch(u);
              if (res && res.ok) await cache.put(u, res);
            }
          } catch (e) {}
          done++;
        }));
        if (client) {
          client.postMessage({ type: 'CACHE_AUDIO_PROGRESS', done, total });
        }
      }
      if (client) {
        client.postMessage({ type: 'CACHE_AUDIO_DONE', total });
      }
    })());
  }
});
