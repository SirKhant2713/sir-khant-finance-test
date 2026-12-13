/* Your Wallet — offline service worker.
   v1.2.24 stale-version fix (cache v1.2.25): navigations (and index.html) are
   NETWORK-FIRST, so a fresh deploy — and the Google OAuth return,
   which is a navigation — always lands on the current build, never
   on a cached old index. The cache is only the offline fallback.
   Other same-origin assets are stale-while-revalidate. Cross-origin
   requests (Supabase, Worker) are never intercepted.
   Bump CACHE when shipping a new version of the site. */
var CACHE = 'your-wallet-v1.2.25';
var ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/NotoSansMyanmar-Regular.ttf',
  './fonts/NotoSansMyanmar-Bold.ttf'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  var hadOldCache = false;
  e.waitUntil(
    caches.keys().then(function (keys) {
      hadOldCache = keys.some(function (k) { return k !== CACHE; });
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
      .then(function () {
        /* Take over already-open pages NOW (v1.2.24): a page running
           the OLD build has no controllerchange handler, so without
           this the user would see the old version until they happen
           to reopen. Navigating the client to its own URL (hash
           included, so an OAuth return survives) loads the new
           build in the same open. Activate fires once per version,
           so this cannot loop. */
        if (!hadOldCache) return null; /* first install: no reload */
        /* Fire-and-forget: awaiting navigate() inside waitUntil can
           stall activation (the navigation it starts is served by
           this worker), so kick it off and let activate finish. */
        self.clients.matchAll({ type: 'window' }).then(function (clients) {
          clients.forEach(function (c) {
            try { var pr = c.navigate(c.url); if (pr && pr.catch) pr.catch(function () {}); }
            catch (err) {}
          });
        });
        return null;
      })
  );
});

function isNavigation(req) {
  if (req.mode === 'navigate') return true;
  try {
    var path = new URL(req.url).pathname;
    return path === '/' || /\/index\.html$/.test(path) || /\/$/.test(path);
  } catch (err) {
    return false;
  }
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; /* never intercept API calls */

  if (isNavigation(e.request)) {
    /* Network-first: current build wins; cache only when offline. */
    e.respondWith(
      fetch(e.request).then(function (res) {
        if (res && res.status === 200) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put('./index.html', copy);
          });
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true });
      })
    );
    return;
  }

  /* Assets: stale-while-revalidate (fast + self-refreshing). */
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var network = fetch(e.request).then(function (res) {
        if (res && res.status === 200) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(e.request, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    })
  );
});
