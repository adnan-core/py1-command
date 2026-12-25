/* PY1 Command — Offline-First Service Worker
 * Strictly caches static app assets only.
 * Never caches Supabase API/Auth requests and never touches localStorage user data.
 */
const CACHE_NAME = "py1-command-v17b";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest?v=20261225-17b",
  "./css/styles.css?v=20261225-17b",
  "./js/store.js?v=20261225-17b",
  "./js/sync.js?v=20261225-17b",
  "./js/engine.js?v=20261225-17b",
  "./js/app.js?v=20261225-17b",
  "./data/competencies.json",
  "./data/schedule.json",
  "./data/pyqs.json",
  "./data/exam_pattern.json",
  "./data/academic_calendar.json",
  "./icons/icon.svg",
  "./icons/icon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((cached) => {
          if (cached) return cached;
          return caches.match(req, { ignoreSearch: true }).then((alt) => {
            if (alt) return alt;
            if (req.mode === "navigate") return caches.match("./index.html");
            return Response.error();
          });
        })
      )
  );
});
