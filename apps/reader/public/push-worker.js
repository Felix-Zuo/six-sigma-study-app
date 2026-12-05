// The notification settings page can register as soon as this small worker is active.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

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
      body: "新的学习内容已送达，点开阅读。", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png",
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
