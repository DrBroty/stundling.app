// Service Worker (0.0.2): installierbar + Stempeluhr offline.
// - Die Seite /app/zeit wird beim Besuch zwischengespeichert, damit sie ohne Netz startet.
// - Stempel-Ereignisse selbst sammelt die Seite im Browser-Speicher und sendet sie später (kein Hintergrund-Sync nötig).
const STATIC = "stundling-static-v2";
const PAGES = "stundling-pages-v2";
const OFFLINE = "/offline.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.add(OFFLINE)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  // Unveränderliche Next-Dateien: zuerst aus dem Speicher
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          // Nur die Stempelseite merken, und nur echte Antworten (keine Weiterleitung zur Anmeldung)
          if (url.pathname === "/app/zeit" && res.ok && !res.redirected) {
            (await caches.open(PAGES)).put(new Request(url.origin + "/app/zeit"), res.clone());
          }
          return res;
        } catch {
          const pages = await caches.open(PAGES);
          if (url.pathname === "/app/zeit" || url.pathname === "/app") {
            const hit = await pages.match(new Request(url.origin + "/app/zeit"));
            if (hit) return hit;
          }
          return (await caches.match(OFFLINE)) ?? Response.error();
        }
      })(),
    );
  }
});
