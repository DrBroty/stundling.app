"use client";
import { useEffect, useState } from "react";

/** Registriert den Service Worker und zeigt "Neue Version" erst, wenn eine wartet. Aktualisiert wird nur nach Klick. */
export function RegisterSW() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    let reloading = false;
    const hadController = !!navigator.serviceWorker.controller;
    const onController = () => {
      // Erste Übernahme (keine alte Version) braucht kein Neuladen
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    let timer: ReturnType<typeof setInterval> | undefined;
    const onVisible = () => { if (document.visibilityState === "visible") void reg?.update().catch(() => {}); };
    let reg: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker.register("/sw.js").then((r) => {
      reg = r;
      const watch = (w: ServiceWorker | null) => {
        if (!w) return;
        w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) setWaiting(w); });
      };
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
      watch(r.installing);
      r.addEventListener("updatefound", () => watch(r.installing));
      timer = setInterval(() => void r.update().catch(() => {}), 60 * 60 * 1000);
      document.addEventListener("visibilitychange", onVisible);
    }).catch(() => {});
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearInterval(timer);
    };
  }, []);

  if (!waiting) return null;
  return (
    <output className="pwa-bar" data-testid="update-bar">
      <span>Neue Version verfügbar.</span>
      <button className="small primary" onClick={() => waiting.postMessage("SKIP_WAITING")}>Jetzt aktualisieren</button>
      <button className="small" onClick={() => setWaiting(null)} aria-label="Später">Später</button>
    </output>
  );
}
