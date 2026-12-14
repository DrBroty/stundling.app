"use client";
import { useEffect } from "react";

/** Auf der Anmeldeseite: zwischengespeicherte Seiten des vorigen Kontos entfernen (gemeinsam genutzte Geräte). */
export function ClearPageCache() {
  useEffect(() => {
    if ("caches" in window) void caches.delete("stundling-pages-v2");
  }, []);
  return null;
}
