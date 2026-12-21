// Service worker of the web version: keeps the app shell, so the app opens offline. build-pwa.ts fills in VERSION and FILES.
// Every file is served from the cache first; a new build (new VERSION) fetches them all again and drops the old cache.
const VERSION = "__VERSION__";
const FILES = __FILES__;
const CACHE = "dreepy-" + VERSION;
// /spatial/<id>.wav: Atmos songs rendered as a WAV (its own fetch handler; the head model in the "openjoc-hrtf" cache is not ours to delete)
importScripts("/sw-spatial.js");

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("dreepy-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/spatial/")) return;
  const key = req.mode === "navigate" ? "/" : req; // one page for every path (/, /player, /docs/...): the page reads its own address
  e.respondWith(caches.match(key, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    // a chunk that is not in FILES (three.js): kept from its first use on
    if (res.ok && /^\/chunk-\w+\.js$/.test(url.pathname)) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})); }
    return res;
  })));
});
