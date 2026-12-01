// Network first: new deploys and data show up immediately. The cache is only an offline fallback.
const C = "boyz-v3";
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || ["/api", "/messages", "/beer", "/photo", "/auth", "/push", "/avatar"].includes(u.pathname)) return;
  e.respondWith(fetch(e.request, { cache: "no-store" }).then((r) => { const c = r.clone(); caches.open(C).then((x) => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match("/"))));
});

// Web Push. iOS needs every push to show a notification, so this always does (even if the payload is odd).
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { try { m = { b: e.data.text() }; } catch {} }
  e.waitUntil(self.registration.showNotification(m.t || "Boyz 100", {
    body: m.b || "Open the app", tag: m.tag || undefined, renotify: !!m.tag, icon: self.location.origin + "/icon-512.png", badge: self.location.origin + "/badge-96.png", data: { url: m.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => {
    const c = cs.find((x) => new URL(x.url).origin === self.location.origin);
    if (c) { await c.focus().catch(() => {}); try { return await c.navigate(url); } catch { return; } }
    return self.clients.openWindow(url);
  }));
});
