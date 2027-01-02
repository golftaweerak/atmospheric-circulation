const CACHE_PREFIX = 'atmospheric-circulation-';
const CACHE_NAME = 'atmospheric-circulation-v64';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/main.css',
  './assets/icon.svg',
  './js/core/physics-radiation.js',
  './js/core/climate-data.js',
  './js/core/physics-wind.js',
  './js/core/physics-circulation3d.js',
  './js/core/physics-ocean-enso.js',
  './js/core/scenarios.js',
  './js/core/missions.js',
  './js/render/canvas-labels.js',
  './js/render/diorama-mode1-3d.js',
  './js/render/diorama-mode2-3d.js',
  './js/render/diorama-mode3-3d.js',
  './js/render/mode1-radiation.js',
  './js/render/mode2-pressure-wind.js',
  './js/render/mode3-circulation3d.js',
  './js/render/mode4-ocean-enso.js',
  './js/render/charts.js',
  './js/app.js',
  './share/aurora-shell.css',
  './share/aurora-sidebar.js',
  './share/realworld/physics-solvers.js',
  './share/sim-bridge.js',
  './share/sim-gamification.js',
  './share/sims-catalog.js',
  './share/canvas-labels.js',
  './share/vendor/three.module.min.js',
  './share/vendor/three.core.min.js',
  './share/vendor/d3-geo.min.js',
  './share/vendor/topojson-client.min.js',
  './share/realworld/cartography-engine.js',
  './share/realworld/diorama-core.js',
  './share/realworld/globe-engine.js',
  './share/realworld/flow-streamlines.js',
  './share/realworld/cross-section-lighting.js',
  './share/realworld/ocean-diorama-engine.js',
  './share/realworld/stability-diorama-engine.js',
  './share/realworld/trajectory-ribbons-3d.js',
  './share/math-core.js',
  './share/fonts/kanit-500-thai.woff2',
  './share/fonts/kanit-500-latin.woff2',
  './share/fonts/kanit-600-thai.woff2',
  './share/fonts/kanit-600-latin.woff2',
  './share/fonts/kanit-700-thai.woff2',
  './share/fonts/kanit-700-latin.woff2',
  './share/fonts/sarabun-400-thai.woff2',
  './share/fonts/sarabun-400-latin.woff2',
  './share/fonts/sarabun-500-thai.woff2',
  './share/fonts/sarabun-500-latin.woff2',
  './share/fonts/sarabun-600-thai.woff2',
  './share/fonts/sarabun-600-latin.woff2',
  './share/fonts/sarabun-700-thai.woff2',
  './share/fonts/sarabun-700-latin.woff2',
];

const DEFERRED_WARM_URLS = [
  './share/geo/world-110m.topo.json',
  './share/geo/asia-thailand-50m.topo.json'
];

function isCacheable(res) {
  return Boolean(res && res.status === 200 && (res.type === 'basic' || res.type === 'cors'));
}

function matchCurrentCache(req, opts) {
  return caches.open(CACHE_NAME).then((cache) => cache.match(req, opts));
}

function isCodeAsset(pathname) {
  return pathname.endsWith('/') || /\.(?:html|css|js|mjs|webmanifest)$/i.test(pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        PRECACHE_URLS.map(async (u) => {
          const req = isCodeAsset(u) ? new Request(u, { cache: 'no-cache' }) : u;
          const res = await fetch(req);
          if (!res.ok) throw new Error(`Failed to precache ${u}: ${res.status}`);
          await cache.put(u, res);
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
      .then(() => {
        setTimeout(() => {
          caches.open(CACHE_NAME).then((cache) => {
            Promise.allSettled(
              DEFERRED_WARM_URLS.map((u) =>
                cache.match(u, { ignoreSearch: true }).then((hit) =>
                  hit ? null : fetch(u).then((res) => (isCacheable(res) ? cache.put(u, res) : null)).catch(() => null)
                )
              )
            );
          }).catch(() => {});
        }, 2000);
      })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (isCacheable(res)) {
            const copy = res.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {})
            );
          }
          return res;
        })
        .catch(() =>
          matchCurrentCache(req, { ignoreSearch: true })
            .then((cached) => cached || matchCurrentCache('./index.html', { ignoreSearch: true }))
            .then((cached) => cached || Response.error())
        )
    );
    return;
  }

  if (isCodeAsset(url.pathname)) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (isCacheable(res)) {
            const copy = res.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {})
            );
          }
          return res;
        })
        .catch(() => matchCurrentCache(req, { ignoreSearch: true }).then((cached) => cached || Response.error()))
    );
    return;
  }

  event.respondWith(
    matchCurrentCache(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (isCacheable(res)) {
          const copy = res.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {})
          );
        }
        return res;
      }).catch(() => Response.error());
    })
  );
});
