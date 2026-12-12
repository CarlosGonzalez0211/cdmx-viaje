// Offline shell. Bump VERSION after changing any file in site/ other than data.enc.json.
const VERSION = 'v4';
const CACHE = `viaje-${VERSION}`;
const DATA = 'data.enc.json';
const SHELL = [
  './',
  'index.html',
  'app.css',
  'app.js',
  'crypto.js',
  'manifest.webmanifest',
  'icons/ui.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'fonts/bricolage.woff2',
  'fonts/jakarta.woff2',
  'vendor/leaflet.js',
  'vendor/leaflet.css',
  'vendor/images/layers.png',
  'vendor/images/layers-2x.png',
  'vendor/images/marker-icon.png',
];

// A 200 page from a bad deploy or a host fallback must never replace the saved trip.
async function isTripData(response) {
  if (!response.ok) return false;
  try {
    const body = await response.clone().json();
    const hex = (v) => typeof v === 'string' && /^(?:[0-9a-f]{2})+$/.test(v);
    return Number.isInteger(body.iterations) && hex(body.salt) && hex(body.iv) && hex(body.data);
  } catch {
    return false;
  }
}

// If the data is not valid the install fails, so the previous version and its saved copy stay.
async function precache() {
  const cache = await caches.open(CACHE);
  const fresh = (url) => new Request(url, { cache: 'reload' });
  const data = await fetch(fresh(DATA));
  if (!await isTripData(data)) throw new Error('data.enc.json is not valid');
  await cache.addAll(SHELL.map(fresh));
  await cache.put(DATA, data);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('viaje-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Data: fresh from the network when possible, the saved copy when offline or the signal is very slow.
async function freshData(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(DATA);
  const spare = saved?.clone();
  const network = fetch(request, { cache: 'no-cache' }).then(async (response) => {
    if (await isTripData(response)) await cache.put(DATA, response.clone());
    else if (saved) return saved;
    return response;
  });
  if (!saved) return network;
  const slow = new Promise((resolve) => setTimeout(resolve, 4000, spare));
  return Promise.race([network.catch(() => saved), slow]);
}

async function fromShell(request) {
  const cache = await caches.open(CACHE);
  const scope = new URL(self.registration.scope).pathname;
  const { pathname } = new URL(request.url);
  const isHome = request.mode === 'navigate' && (pathname === scope || pathname === `${scope}index.html`);
  const saved = await cache.match(isHome ? 'index.html' : request, { ignoreSearch: true });
  return saved ?? fetch(request);
}

// Only same-origin requests are handled: map tiles go straight to the network and are never stored.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(url.pathname.endsWith(`/${DATA}`) ? freshData(request) : fromShell(request));
});
