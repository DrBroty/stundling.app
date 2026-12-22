// Service Worker (0.0.9.4): installierbar, App-Hülle offline, Stempeluhr offline, Update erst nach Zustimmung.
// - Statische Dateien (Skripte, Schrift, Icons) kommen zuerst aus dem Speicher.
// - Die Stempelseite /app/zeit wird beim Besuch gemerkt und startet ohne Netz. Bei schwachem Netz (> 3 s) auch.
// - Stempel-Ereignisse sammelt die Seite im Browser-Speicher (localStorage) und sendet sie später.
// - Eine neue Version wartet, bis die Seite "SKIP_WAITING" schickt (Knopf "Jetzt aktualisieren").
// Bei Änderungen an dieser Datei VERSION erhöhen, sonst erkennt der Browser die Änderung nicht zuverlässig.
const VERSION = "2026-12-22-1"; // Redesign: Zettel und Zeitband, Inter statt Nunito
const STATIC = "stundling-static-v2";
const PAGES = "stundling-pages-v2"; // Name auch in ClearPageCache.tsx und Abmelden
const SHELL = "stundling-shell-v2";
const OFFLINE = "/offline.html";
const STAMP = "/app/zeit";
const MAX_STATIC = 250;
const SHELL_FILES = [OFFLINE, "/icon.svg", "/icon-192.png", "/fonts/inter-latin-wght-normal.woff2", "/fonts/inter-latin-ext-wght-normal.woff2"];
const KEEP = [STATIC, PAGES, SHELL];

self.addEventListener("install", (e) => {
  // Kein skipWaiting: die Seite fragt den Nutzer (UpdateBanner). Erste Installation aktiviert sich von selbst.
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
      const st = await caches.open(STATIC);
      const keys = await st.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STATIC))) await st.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
  if (e.data === "VERSION") e.source?.postMessage({ version: VERSION });
});

const isStatic = (p) => p.startsWith("/_next/static/") || p.startsWith("/fonts/") || /^\/(icon|apple-touch-icon)[^/]*\.(png|svg)$/.test(p);

async function cacheFirst(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

async function navigate(req, url) {
  const pages = await caches.open(PAGES);
  const stampKey = new Request(url.origin + STAMP);
  const isStamp = url.pathname === STAMP;
  const fromCache = async () => {
    if (isStamp || url.pathname === "/app") {
      const hit = await pages.match(stampKey);
      if (hit) return hit;
    }
    return (await caches.match(OFFLINE)) ?? Response.error();
  };
  const net = fetch(req).then((res) => {
    // Nur echte Antworten merken (keine Weiterleitung zur Anmeldung, keine Fehlerseite)
    if (isStamp && res.ok && !res.redirected) pages.put(stampKey, res.clone());
    return res;
  });
  if (isStamp && (await pages.match(stampKey))) {
    // Schwaches Netz: nach 3 s die gemerkte Seite zeigen, Abruf läuft weiter und aktualisiert den Speicher
    const slow = new Promise((r) => setTimeout(() => r(null), 3000));
    const first = await Promise.race([net.catch(() => null), slow]);
    return first ?? (await fromCache());
  }
  try {
    return await net;
  } catch {
    return fromCache();
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (isStatic(url.pathname)) {
    e.respondWith(cacheFirst(req, url.pathname.startsWith("/_next/") ? STATIC : SHELL).catch(() => Response.error()));
    return;
  }
  if (req.mode === "navigate") e.respondWith(navigate(req, url));
});

// Push-Benachrichtigungen: jede Nachricht muss eine Anzeige erzeugen (iPhone/Safari verlangt das).
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* ungültig */ }
  e.waitUntil(self.registration.showNotification(d.title || "Stundling", {
    body: d.body || "", tag: d.tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: d.url || "/app" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/app";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
