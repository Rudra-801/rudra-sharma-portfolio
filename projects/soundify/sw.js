const cacheName = 'soundify-shell-1';
const files = ['index.html', 'style.css', 'script.js', 'manifest.webmanifest', 'assets/icon.png'];
const shell = new Set(files.map(file => new URL(file, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...shell])));
});
self.addEventListener('fetch', event => {
  const req = event.request;
  // Keep audio range requests, OAuth redirects and APIs out of the shell cache.
  if (req.method !== 'GET' || !shell.has(req.url)) return;
  event.respondWith(fetch(req).then(async response => {
    if (response.ok) {
      const cache = await caches.open(cacheName);
      await cache.put(req, response.clone()).catch(() => {});
    }
    return response;
  }).catch(() => caches.match(req)));
});
