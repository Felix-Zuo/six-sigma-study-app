const CACHE_NAME = "six-sigma-study-v0.12.0";
const CORE_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/reading-cover.webp",
  "/covers/flight.webp",
  "/covers/fold.webp",
  "/covers/tide.webp",
  "/covers/cloth.webp",
  "/fonts/Spectral-Regular.ttf",
  "/fonts/Spectral-SemiBold.ttf",
  "/content/catalog.json",
  "/content/dictionary.json",
  "/content/manual.json",
  "/content/assets/asset-manifest.json"
];

async function cacheApplicationShell(cache) {
  const response = await fetch("/index.html", { cache: "reload" });
  if (!response.ok) {
    throw new Error(`index preload failed: ${response.status}`);
  }

  const html = await response.clone().text();
  await cache.put("/", response.clone());
  await cache.put("/index.html", response);

  const urls = new Set(CORE_ASSETS);
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = new URL(match[1], self.location.origin);
    if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
      urls.add(url.pathname);
    }
  }
  await cache.addAll([...urls]);
}

async function cacheFigureAssets(cache) {
  try {
    const response = await fetch("/content/assets/asset-manifest.json");
    if (!response.ok) {
      return;
    }
    const manifest = await response.json();
    const paths = Array.isArray(manifest.assets)
      ? manifest.assets.map((asset) => `/content/${asset.path}`)
      : [];
    await cache.addAll(paths);
  } catch (error) {
    console.warn("figure precache skipped", error);
  }
}

async function cacheBookPackages(cache) {
  try {
    const response = await fetch("/content/catalog.json", { cache: "reload" });
    if (!response.ok) {
      return;
    }
    const catalog = await response.json();
    const paths = Array.isArray(catalog.books)
      ? catalog.books
          .map((book) => book && book.contentPath)
          .filter(Boolean)
          .map((path) => `/${path}`)
      : [];
    if (paths.length > 0) {
      await cache.addAll([...new Set(paths)]);
    }
  } catch (error) {
    console.warn("book package precache skipped", error);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cacheApplicationShell(cache).then(() => cacheBookPackages(cache)).then(() => cacheFigureAssets(cache)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("six-sigma-study-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let payload;
    try { payload = event.data?.json(); } catch { return; }
    if (payload?.v === 1 && payload.kind === "test") {
      await self.registration.showNotification("FLY view · 通知连接成功", {body:"这是一条测试通知，没有学习资料正文。",icon:"/icons/icon-192.png",tag:"fly-view-push-test",renotify:false,data:{kind:"test"}});
      return;
    }
    if (payload?.v !== 1 || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(payload.materialId || "") || !Number.isSafeInteger(payload.revision) || payload.revision < 1) return;
    await self.registration.showNotification("FLY view · 有新内容", {
      body: "新的学习内容已送达，点开查收。", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png",
      tag: `fly-view-${payload.materialId}-${payload.revision}`, renotify: false,
      data: { materialId: payload.materialId }
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.notification.data?.kind === "test") { event.waitUntil(self.clients.openWindow("/push.html#test=ok")); return; }
  const id = event.notification.data?.materialId;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(id || "")) return;
  event.waitUntil(self.clients.openWindow(`/push.html#material=${encodeURIComponent(id)}`));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (new URL(request.url).pathname.startsWith("/api/") || request.headers.has("Authorization")) return;
  if (request.method !== "GET") {
    return;
  }

  if (request.mode === "navigate") {
    const navigationUrl = new URL(request.url);
    const isApplicationShell = navigationUrl.origin === self.location.origin
      && ["/", "/index.html"].includes(navigationUrl.pathname);
    // Standalone pages (including the private pairing entry) must never replace
    // the offline reader shell or fall back to a different page's contents.
    if (!isApplicationShell) return;
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          const contentType = response.headers.get("content-type") || "";
          if (response.ok && !response.redirected && contentType.includes("text/html")) {
            try {
              const cache = await caches.open(CACHE_NAME);
              await cache.put("/", response.clone());
              await cache.put("/index.html", response.clone());
            } catch {
              // A cache quota failure must not turn an available online page
              // into a failed navigation. The previous offline shell survives.
            }
          }
          return response;
        })
        .catch(async () => (await caches.match("/")) || (await caches.match("/index.html")) || Response.error())
    );
    return;
  }

  const requestUrl = new URL(request.url);
  // Registration pages and their credentials must always use the current code.
  if (["/push.html", "/push-setup.js", "/push.css"].includes(requestUrl.pathname)) return;
  if (requestUrl.pathname === "/content/private/question-bank.private.json") {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          const contentType = response.headers.get("content-type") || "";
          if (!response.ok || !contentType.includes("application/json")) {
            throw new Error(`private bank response rejected: ${response.status} ${contentType}`);
          }
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || Response.error()))
    );
    return;
  }

  if (requestUrl.pathname.startsWith("/content/") && requestUrl.pathname.endsWith(".json")) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          if (!response.ok) {
            throw new Error(`content response rejected: ${response.status}`);
          }
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || Response.error()))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
