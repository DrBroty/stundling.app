"use client";
import { useState } from "react";

/** Leitung am Terminal: übernimmt die aktuelle Position des Geräts als Standort des Terminals. */
export function GeoPick() {
  const [msg, setMsg] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const pick = () => {
    setMsg("Standort wird bestimmt …");
    if (!("geolocation" in navigator)) { setMsg("Dieses Gerät kann den Standort nicht bestimmen."); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setLat(String(p.coords.latitude)); setLng(String(p.coords.longitude)); setMsg(`Standort übernommen (Genauigkeit ca. ${Math.round(p.coords.accuracy)} m). Jetzt speichern.`); },
      () => setMsg("Keine Freigabe. Bitte Standort im Browser erlauben."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  return (
    <>
      <input type="hidden" name="lat" value={lat} /><input type="hidden" name="lng" value={lng} />
      <button type="button" className="small" onClick={pick}>Aktuellen Standort übernehmen</button>
      {msg && <output className="muted hint" style={{ margin: 0 }}>{msg}</output>}
    </>
  );
}
