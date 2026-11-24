// Service worker de SOMA (PWA). Hace que SOMA se pueda instalar como app y que abra rápido.
//
// Regla: aquí SOLO se guardan archivos que no cambian (el código de Next con su huella en el nombre,
// íconos) y la página "sin conexión". NUNCA páginas ni respuestas de /api: los saldos, cuotas y
// préstamos siempre vienen del servidor, y una copia vieja mostraría dinero que ya no es.
// Si cambias esta lógica, sube VERSION para que los teléfonos borren lo anterior.
const VERSION = 'soma-v1';
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/icons/icon-192.png', '/brand/soma-logo.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Páginas: siempre de la red; sin internet, la página "sin conexión".
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Código de Next (/_next/static: el nombre cambia en cada versión) e íconos: primero lo guardado.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/brand/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((cache) => cache.put(req, copy)); }
        return res;
      })),
    );
  }
  // Todo lo demás (/api, datos, imágenes de comprobantes…): directo a la red, sin guardar nada.
});
