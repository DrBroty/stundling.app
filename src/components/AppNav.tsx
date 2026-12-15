"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

type Item = { href: string; label: string; icon: "grid" | "clock" | "calendar" | "plan" | "palm" | "team" | "user" | "building" | "dots"; match: (p: string) => boolean; more?: boolean };

/**
 * Desktop: feste Leiste links mit allen Punkten.
 * Handy und Tablet: unten höchstens fünf Punkte, der Rest steht unter "Mehr".
 */
export function AppNav({ lead, firma }: { lead: boolean; firma?: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const items: Item[] = [
    { href: "/app", label: "Übersicht", icon: "grid", match: (p) => p === "/app" },
    { href: "/app/zeit", label: "Stempeln", icon: "clock", match: (p) => p === "/app/zeit" || p.startsWith("/app/zeit/eintrag") },
    { href: "/app/zeit/monat", label: "Monat", icon: "calendar", match: (p) => p.startsWith("/app/zeit/monat") },
    { href: "/app/plan", label: "Dienstplan", icon: "plan", match: (p) => p.startsWith("/app/plan") },
    { href: "/app/abwesenheit", label: "Urlaub", icon: "palm", match: (p) => p.startsWith("/app/abwesenheit"), more: true },
    ...(lead ? [{ href: "/app/zeit/team", label: "Team", icon: "team" as const, match: (p: string) => p.startsWith("/app/zeit/team"), more: true }] : []),
    ...(firma ? [{ href: "/app/firma", label: "Firma", icon: "building" as const, match: (p: string) => p.startsWith("/app/firma") || p.startsWith("/app/mitarbeiter"), more: true }] : []),
    { href: "/app/konto", label: "Konto", icon: "user", match: (p) => p.startsWith("/app/konto"), more: true },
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
