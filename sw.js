const V = 'estilo-v1';
const ARCHIVOS = ['./', 'index.html', 'app.js', 'core.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Funciona sin internet: responde desde la copia local y la actualiza en segundo plano.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(r).then((hit) => {
      const red = fetch(r).then((resp) => {
        if (resp && resp.ok) {
          const copia = resp.clone();
          caches.open(V).then((c) => c.put(r, copia));
        }
        return resp;
      }).catch(() => hit);
      return hit || red;
    })
  );
});
