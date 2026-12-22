// Ouvre l'appli même hors ligne : réseau d'abord, copie locale sinon.
const CACHE = 'watch-tracker';
const FICHIERS = ['./', 'style.css', 'logo.svg', 'app.js', 'logic.js', 'catalogue.js', 'populaires.json', 'index-titres.js', 'ouvrier.js', 'titres.json', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const URLS = FICHIERS.map(f => new URL(f, self.registration.scope).href);

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(URLS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = e.request.url.split(/[?#]/)[0];
  if (e.request.method !== 'GET' || !URLS.includes(url)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copie = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url, copie))); }
    return r;
  }).catch(() => caches.match(url)));
});
