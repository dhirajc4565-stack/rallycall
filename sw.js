const CACHE_NAME = 'rallycall-v16';
const TILE_CACHE_NAME = 'rallycall-tiles-v1';
const MAX_TILE_CACHE_ENTRIES = 250;
const ALLOWED_CACHE_PATTERN = /^rallycall-(v\d+|tiles-v\d+)$/;

function isValidCacheName(name) {
  return typeof name === 'string' && ALLOWED_CACHE_PATTERN.test(name);
}

function isAllowedTileUrl(url) {
  if (url.protocol !== 'https:') return false;
  if (url.origin === 'https://tiles.openfreemap.org') return true;
  if (url.origin === 'https://tile.openstreetmap.org') return true;
  if (url.origin === 'https://s3.amazonaws.com' && url.pathname.startsWith('/elevation-tiles-prod/')) {
    return true;
  }
  return false;
}

function isWithinSwScope(url) {
  try {
    const scopePath = new URL(self.registration.scope).pathname;
    return url.origin === self.location.origin && url.pathname.startsWith(scopePath);
  } catch {
    return url.origin === self.location.origin;
  }
}

async function trimTileCache() {
  if (!isValidCacheName(TILE_CACHE_NAME)) return;
  try {
    const cache = await caches.open(TILE_CACHE_NAME);
    const keys = await cache.keys();
    const overflow = keys.length - MAX_TILE_CACHE_ENTRIES;
    for (let i = 0; i < overflow; i++) {
      await cache.delete(keys[i]);
    }
  } catch {
    // Ignore tile cache trim errors.
  }
}

const APP_SHELL = [
  './',
  './index.html',
  './privacy.html',
  './style.css',
  './legal.css',
  './boot-guard.js',
  './api-guard.js',
  './app.js',
  './corners.js',
  './caller.js',
  './voice.js',
  './styles/make-style.js',
  './vendor/fonts/plus-jakarta-sans.css',
  './vendor/fonts/files/plus-jakarta-sans-latin-500-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-600-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-700-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-800-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-ext-500-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-ext-600-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-ext-700-normal.woff2',
  './vendor/fonts/files/plus-jakarta-sans-latin-ext-800-normal.woff2',
  './vendor/maplibre-gl/maplibre-gl.css',
  './vendor/maplibre-gl/maplibre-gl.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/leaflet.js',
  './voices/manifest.json',
  './img/map-styles/gta.webp',
  './img/map-styles/atlas.webp',
  './img/map-styles/neon.webp',
  './img/map-styles/hud.webp',
  './img/map-styles/terrain.webp',
  './img/map-styles/classic.webp',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
];

self.addEventListener('install', (event) => {
  if (!isValidCacheName(CACHE_NAME)) return;
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(APP_SHELL.map((url) => cache.add(url))))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  const validSet = new Set([CACHE_NAME, TILE_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !isValidCacheName(key) || !validSet.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .catch(() => {})
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Third-party requests: never cache APIs/search/routing; cache map tiles only with a strict cap.
  if (url.origin !== self.location.origin) {
    if (!isAllowedTileUrl(url) || !isValidCacheName(TILE_CACHE_NAME)) {
      return;
    }
    event.respondWith(
      caches.open(TILE_CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((response) => {
            if (response && response.ok && response.type !== 'opaque') {
              const copy = response.clone();
              cache.put(event.request, copy).then(() => trimTileCache()).catch(() => {});
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Enforce same-origin + app scope restriction.
  if (!isWithinSwScope(url)) {
    return;
  }

  // Lazy cache-first for selected voice pack clips.
  if (url.pathname.includes('/voices/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, copy))
            .catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        })
      )
  );
});
