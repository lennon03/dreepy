// Service worker of the Android app: only the spatial WAV (web/pwa/spatial-sw-entry.ts). Nothing is precached: the files are in the app,
// and a cache would serve the old ones after an update. build-android.ts fills in VERSION, so an update also replaces this worker.
// Build __VERSION__
importScripts("/sw-spatial.js");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
