"use client";
import { useEffect, useState } from "react";
import { removePushAction, savePushAction } from "@/app/push-actions";

const b64 = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))) : "");
const key = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Schaltet Benachrichtigungen für dieses Gerät ein oder aus. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<"loading" | "unsupported" | "denied" | "off" | "on">("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration();
      setState((await reg?.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function enable() {
    setBusy(true); setError("");
    try {
      const reg = await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== "granted") { setState("denied"); return; }
      const s = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(publicKey) }));
      const r = await savePushAction({ endpoint: s.endpoint, p256dh: b64(s.getKey("p256dh")), auth: b64(s.getKey("auth")), device: navigator.userAgent.slice(0, 120) });
      if (r.error) throw new Error(r.error);
      setState("on");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Das hat nicht geklappt.");
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setError("");
    try {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (s) { await removePushAction(s.endpoint); await s.unsubscribe(); }
      setState("off");
    } catch { setError("Das hat nicht geklappt."); } finally { setBusy(false); }
  }

  if (state === "loading") return null;
  if (state === "unsupported") return <p className="muted">Dieses Gerät oder dieser Browser unterstützt keine Benachrichtigungen. Auf dem iPhone zuerst die App zum Home-Bildschirm hinzufügen (iOS 16.4 oder neuer).</p>;
  if (state === "denied") return <p className="muted">Benachrichtigungen sind im Browser blockiert. Erlauben Sie sie in den Einstellungen der Seite.</p>;
  return (
    <div>
      {state === "on" ? <p>Auf diesem Gerät eingeschaltet.</p> : <p className="muted">Auf diesem Gerät ausgeschaltet.</p>}
      <button className={state === "on" ? "" : "primary"} onClick={state === "on" ? disable : enable} disabled={busy}>{state === "on" ? "Ausschalten" : "Einschalten"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
