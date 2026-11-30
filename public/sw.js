const CACHE_NAME = 'karyaloop-shell-dev-v1';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/samples/sample-en-01.wav',
  '/samples/sample-hi-01.wav',
  '/samples/sample-te-01.wav'
];

function isApiRequestUrl(url) {
  return url.pathname === '/api' || url.pathname.startsWith('/api/');
}

function isStaticAssetPath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/samples/') ||
    pathname.startsWith('/icons/')
  );
}

self.addEventListener('install', (event) => {
  // Never call self.skipWaiting() automatically so unconfirmed/active drafts are preserved.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('karyaloop-shell-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  // Strictly NetworkOnly for all /api/* routes: never read from or write to Cache Storage.
  if (isApiRequestUrl(url)) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.method !== 'GET') {
    return;
  }

  const isNavigation = request.mode === 'navigate';
  if (!isNavigation && !isStaticAssetPath(url.pathname)) {
    return;
  }

  const cacheLookupKey = isNavigation ? '/index.html' : url.pathname;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(cacheLookupKey);
      if (cached) {
        return cached;
      }

      const networkResponse = await fetch(request);
      if (
        networkResponse &&
        networkResponse.ok &&
        networkResponse.type === 'basic' &&
        !isApiRequestUrl(url) &&
        isStaticAssetPath(url.pathname)
      ) {
        await cache.put(cacheLookupKey, networkResponse.clone());
      }
      return networkResponse;
    })
  );
});
