// Minimal service worker: it only makes the site installable. Every request still goes straight to the network,
// so players always get the latest version and nothing is ever served from an old cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
