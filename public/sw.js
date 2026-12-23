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

const entryId = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function notificationEntry(data) {
  const card = data?.purchaseId !== undefined;
  const id = card ? data.purchaseId : data?.id;
  if (typeof id !== "string" || !entryId.test(id)) return null;
  return {id, kind: card ? "compra" : "pix"};
}

self.addEventListener("push", event => {
  let entry;
  try {
    entry = notificationEntry(event.data?.json());
  } catch {
    return;
  }
  if (!entry) return;
  const {id, kind} = entry;
  event.waitUntil(self.registration.showNotification("Money Log Plus", {
    body: kind === "compra" ? "Nova compra no cartão C6. Toque para conferir." : "Novo Pix no C6. Toque para revisar.",
    icon: "/ml-icon-192.png", tag: kind + "-" + id,
    data: kind === "compra" ? {purchaseId:id} : {id},
  }));
});

async function openEntry(path) {
  const windows = await self.clients.matchAll({type:"window", includeUncontrolled:true});
  const app = windows.find(client => new URL(client.url).origin === self.location.origin);
  if (app) {
    try {
      const page = await app.navigate(path);
      if (page) return await page.focus();
    } catch {
      // A janela pode ter sido fechada antes da navegação.
    }
  }
  return self.clients.openWindow(path);
}

self.addEventListener("notificationclick", event => {
  const entry = notificationEntry(event.notification.data);
  event.notification.close();
  event.waitUntil(entry
    ? openEntry("/contas?" + entry.kind + "=" + entry.id)
    : self.clients.openWindow("/"));
});
