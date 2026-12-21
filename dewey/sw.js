/* Offline shell for Dewey when the folder is served over http or https. */
const CACHE = "dewey-shell-v1";
const SHELL = ["./dewey.html", "./dewey.webmanifest"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    return cache.addAll(SHELL);
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", function (event) {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  const path = url.pathname;
  const shell = path.endsWith("/dewey.html") || path.endsWith("/dewey.webmanifest") || path.endsWith("/");
  if (!shell) return;
  event.respondWith(fetch(event.request).then(function (res) {
    const copy = res.clone();
    caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
    return res;
  }).catch(function () {
    return caches.match(event.request).then(function (hit) {
      return hit || caches.match("./dewey.html");
    });
  }));
});
