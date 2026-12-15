"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

type Item = { href: string; label: string; icon: "grid" | "clock" | "calendar" | "plan" | "palm" | "team" | "gear" | "monitor" | "dots"; match: (p: string) => boolean; more?: boolean };

/**
 * Desktop: feste Leiste links mit allen Punkten.
 * Handy und Tablet: unten höchstens fünf Punkte, der Rest steht unter "Mehr".
 */
export function AppNav({ lead, firma }: { lead: boolean; firma?: boolean }) {
  const path = usePathname();
  const terminals = useSearchParams().get("ansicht") === "terminals";
  const [open, setOpen] = useState(false);
  const items: Item[] = [
    { href: "/app", label: "Übersicht", icon: "grid", match: (p) => p === "/app" },
    { href: "/app/zeit", label: "Stempeln", icon: "clock", match: (p) => p === "/app/zeit" || p.startsWith("/app/zeit/eintrag") },
    { href: "/app/kalender", label: "Kalender", icon: "calendar", match: (p) => p.startsWith("/app/kalender") || p.startsWith("/app/zeit/monat") },
    { href: "/app/plan", label: "Dienstplan", icon: "plan", match: (p) => p.startsWith("/app/plan") },
    { href: "/app/abwesenheit", label: "Urlaub", icon: "palm", match: (p) => p.startsWith("/app/abwesenheit"), more: true },
    ...(lead ? [{ href: "/app/team", label: "Team", icon: "team" as const, match: (p: string) => p.startsWith("/app/team") || p.startsWith("/app/zeit/team") || p.startsWith("/app/zeit/kosten") || p.startsWith("/app/mitarbeiter"), more: true }] : []),
    ...(firma ? [{ href: "/app/heute", label: "Terminal", icon: "monitor" as const, match: (p: string) => p.startsWith("/app/heute") || (p.startsWith("/app/firma") && terminals), more: true }] : []),
    { href: "/app/einstellungen", label: "Einstellungen", icon: "gear", match: (p) => p.startsWith("/app/einstellungen") || p.startsWith("/app/konto") || (p.startsWith("/app/firma") && !terminals), more: true },
  ];
  const extras = items.filter((i) => i.more);
  const moreActive = extras.some((i) => i.match(path));
  return (
    <nav className="rail" aria-label="App">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={`rail-item${i.href === "/app/zeit" ? " main" : ""}${i.more ? " more-only" : ""}`} aria-current={i.match(path) ? "page" : undefined}>
          <Icon name={i.icon} /><span>{i.label}</span>
        </Link>
      ))}
      <button type="button" className="rail-item rail-more" aria-current={moreActive ? "page" : undefined} onClick={() => setOpen(true)}>
        <Icon name="dots" /><span>Mehr</span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Mehr">
        <ul className="more-list">
          {extras.map((i) => (
            <li key={i.href}>
              <Link href={i.href} onClick={() => setOpen(false)} aria-current={i.match(path) ? "page" : undefined}><Icon name={i.icon} />{i.label}</Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </nav>
  );
}
