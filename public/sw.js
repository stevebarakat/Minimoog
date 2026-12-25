// The production build injects a complete, integrity-checked release manifest.
// Keep this URL stable so existing installations can discover updates.
const BUILD = /* BUILD_MANIFEST */ null;
const CACHE_PREFIX = "minimoog-release-";
const CACHE_NAME = CACHE_PREFIX + BUILD.version;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      await cache.addAll(BUILD.precache.map(({ url, integrity }) =>
        new Request(url, { integrity, cache: "reload", credentials: "same-origin" })
      ));
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error; // A partial release must never replace the working one.
    }
    // Updates wait until the user accepts or all existing windows close.
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE") self.skipWaiting();
  if (event.data?.type === "GET_OFFLINE_STATUS") {
    event.source?.postMessage({ type: "OFFLINE_READY" });
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    // Retain the previous release for in-flight requests from older windows.
    const previous = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).pop();
    await Promise.all(names.filter((name) =>
      ["minimoog-v1", "minimoog-static-v1", "minimoog-audio-v1"].includes(name) ||
      (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME && name !== previous)
    ).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const navigation = request.mode === "navigate" && ["/", "/index.html"].includes(url.pathname);
  const key = navigation ? "/index.html" : url.pathname + url.search;
  const known = navigation || BUILD.precache.some((entry) => entry.url === key);
  if (!known) return; // Never cache analytics, arbitrary URLs or API responses.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(key);
    if (response) return response;
    return fetch(request);
  })());
});
