"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./Icon";

export type TeamRow = {
  userId: string; name: string; role: string; href: string; flag?: string;
  /** Balkenbreiten in Prozent der Skala: Ist, Plan (zusätzlich) */
  istPct: number; planPct: number; markPct: number;
  left: string; right: string; amount: string;
};
export type TeamGroup = { title: string; rows: TeamRow[]; total: string };

const initials = (n: string) => n.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** Personen nach Vertragsart: Balken = Ist (voll), Plan (schraffiert), Strich = Soll bzw. Grenze. */
export function TeamBoard({ groups, toolbar }: { groups: TeamGroup[]; toolbar: React.ReactNode }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => !needle || r.name.toLowerCase().includes(needle)) })).filter((g) => g.rows.length > 0);
  return (
    <div>
      <div className="plan-bar">
        <div className="cal-search team-search"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen…" aria-label="Team durchsuchen" /></div>
        {toolbar}
      </div>
      {shown.length === 0 && <p className="muted">Niemand gefunden.</p>}
      {shown.map((g) => (
        <section key={g.title} className="team-group" aria-label={g.title}>
          <div className="team-group-head"><h2>{g.title} <span className="badge">{g.rows.length}</span></h2><span className="muted">zusammen {g.total}</span></div>
          <ul className="team-list">
            {g.rows.map((r) => (
              <li key={r.userId}>
                <Link href={r.href} className="team-row">
                  <i className="avatar" aria-hidden="true">{initials(r.name)}</i>
                  <span className="team-name"><strong>{r.name}</strong>{r.flag && <small className="neg">{r.flag}</small>}</span>
                  <span className="team-bar">
                    <span className="team-labels"><span>{r.left}</span><span>{r.right}</span></span>
                    <span className="meter" aria-hidden="true">
                      <i className="meter-ist" style={{ width: `${r.istPct}%` }} />
                      <i className="meter-plan" style={{ left: `${r.istPct}%`, width: `${r.planPct}%` }} />
                      <i className="meter-mark" style={{ left: `${r.markPct}%` }} />
                    </span>
                  </span>
                  <strong className="team-amount">{r.amount}</strong>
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
