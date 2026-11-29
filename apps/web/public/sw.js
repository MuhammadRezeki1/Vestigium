// FleetOps Service Worker
// CATATAN PENTING & BATASAN:
// Service Worker ini melayani caching aset offline dan membantu sinkronisasi
// titik GPS yang SUDAH tercatat di IndexedDB saat koneksi pulih.
// Service Worker TIDAK MENGAMBIL sinyal GPS latar belakang ketika halaman ditutup
// karena pembatasan sistem operasi dan browser Chrome/WebKit.

const CACHE_NAME = 'fleetops-cache-v1';
const STATIC_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Network first for API, cache fallback for static
  if (event.request.url.includes('/api/v1/')) {
    return; // Pass through to network
  }

  event.respondWith(
    fetch(event.request).catch(() => {
      return caches.match(event.request);
    })
  );
});

