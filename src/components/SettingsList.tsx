"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./Icon";

export type SettingsGroup = { title: string; items: { href: string; icon: Parameters<typeof Icon>[0]["name"]; title: string; sub: string }[] };

/** Einstellungen als Liste in Gruppen, mit Suche. Jede Zeile führt auf eine Seite mit "‹ Einstellungen" oben. */
export function SettingsList({ groups }: { groups: SettingsGroup[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !needle || `${i.title} ${i.sub}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.items.length > 0);
  return (
    <div className="settings">
      <div className="settings-search">
        <Icon name="search" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen…" aria-label="Einstellungen durchsuchen" />
      </div>
      {shown.length === 0 && <p className="muted">Nichts gefunden.</p>}
      {shown.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="settings-group">{g.title}</h2>
          <ul className="settings-list">
            {g.items.map((i) => (
              <li key={`${i.href}-${i.title}`}>
                <Link href={i.href}>
                  <span className="settings-ico"><Icon name={i.icon} /></span>
                  <span className="settings-text"><strong>{i.title}</strong><small>{i.sub}</small></span>
                  <span className="settings-go"><Icon name="chevron" /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
