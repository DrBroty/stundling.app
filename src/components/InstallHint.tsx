"use client";
import { useEffect, useState } from "react";

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "stundling.install.dismissed";
const DAYS = 30;

/** Hinweis "App installieren": Android/Desktop per Systemdialog, iPhone/iPad mit Anleitung. Nicht in der installierten App. */
export function InstallHint() {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const t = Number(localStorage.getItem(KEY) ?? 0);
    if (t && Date.now() - t < DAYS * 86400_000) return;
    const ua = navigator.userAgent;
    const apple = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    // Auf dem iPhone nur Safari kann installieren (Chrome/Firefox dort ebenfalls, aber mit gleichem Weg über "Teilen")
    // oxlint-disable-next-line react/set-state-in-effect
    if (apple) { setIos(true); setShow(true); }
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as Prompt); setShow(true); };
    const onInstalled = () => setShow(false);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (!show) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* gesperrt */ } setShow(false); };
  return (
    <section className="install-hint" aria-label="App installieren" data-testid="install-hint">
      <p>
        <strong>Stundling als App nutzen.</strong>{" "}
        {prompt ? "Startet schneller und stempelt auch ohne Netz." : ios ? "Tippen Sie auf „Teilen“ und dann auf „Zum Home-Bildschirm“." : ""}
      </p>
      <div className="row">
        {prompt && (
          <button className="small primary" onClick={async () => { await prompt.prompt(); const r = await prompt.userChoice; setPrompt(null); if (r.outcome === "accepted") setShow(false); else dismiss(); }}>Installieren</button>
        )}
        <button className="small" onClick={dismiss}>Nicht jetzt</button>
      </div>
    </section>
  );
}
