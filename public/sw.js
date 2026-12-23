const CACHE_VERSION = "money-log-shell-v2";
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/ml-favicon.png",
  "/ml-icon-192.png",
  "/ml-icon-512.png",
  "/ml-apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOfflinePage = await caches.match(OFFLINE_URL);
        return cachedOfflinePage || Response.error();
      })
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }

        return fetch(request).then((networkResponse) => {
          if (!networkResponse.ok) {
            return networkResponse;
          }

          const responseToCache = networkResponse.clone();
          return caches
            .open(CACHE_VERSION)
            .then((cache) => cache.put(request, responseToCache))
            .then(() => networkResponse);
        });
      })
    );
  }
});

const pixId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
self.addEventListener("push", event => {
  const id = event.data?.json()?.id;
  if (!pixId.test(id)) return;
  event.waitUntil(self.registration.showNotification("Money Log Plus", {
    body: "Novo Pix no C6. Toque para revisar.",
    icon: "/ml-icon-192.png", tag: "pix-" + id, data: {id},
  }));
});

self.addEventListener("notificationclick", event => {
  const id = event.notification.data?.id;
  event.notification.close();
  const path = pixId.test(id) ? "/contas?pix=" + id : "/";
  event.waitUntil(self.clients.openWindow(path));
});
