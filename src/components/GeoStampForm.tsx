"use client";
import { useRef, useState } from "react";

/**
 * Stempeln mit Standortprüfung: Beim Drücken fragt der Browser nach der Position und schickt sie mit.
 * Die Position wird nur zum Vergleich mit dem Terminal benutzt und nicht gespeichert.
 */
export function GeoStampForm({ action, code, label, pflicht }: { action: (f: FormData) => void | Promise<void>; code: string; label: string; pflicht: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const go = () => {
    setBusy(true);
    setMsg("");
    const send = (lat?: number, lng?: number, acc?: number) => {
      const f = form.current!;
      (f.elements.namedItem("lat") as HTMLInputElement).value = lat === undefined ? "" : String(lat);
      (f.elements.namedItem("lng") as HTMLInputElement).value = lng === undefined ? "" : String(lng);
      (f.elements.namedItem("acc") as HTMLInputElement).value = acc === undefined ? "" : String(Math.round(acc));
      f.requestSubmit();
    };
    if (!("geolocation" in navigator)) {
      if (pflicht) { setBusy(false); setMsg("Dieses Gerät kann den Standort nicht bestimmen."); return; }
      send();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => send(p.coords.latitude, p.coords.longitude, p.coords.accuracy),
      () => {
        if (pflicht) { setBusy(false); setMsg("Ohne Standortfreigabe geht das Stempeln hier nicht. Bitte die Freigabe im Browser erlauben."); return; }
        send();
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  };

  return (
    <form ref={form} action={action}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="lat" /><input type="hidden" name="lng" /><input type="hidden" name="acc" />
      <button type="button" className="primary" onClick={go} disabled={busy}>{busy ? "Standort wird geprüft …" : label}</button>
      <p className="muted hint">Ihr Standort wird nur mit dem Terminal verglichen und nicht gespeichert.</p>
      {msg && <p className="error" role="alert">{msg}</p>}
    </form>
  );
}
