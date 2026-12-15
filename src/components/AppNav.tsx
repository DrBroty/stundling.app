"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

type Item = { href: string; label: string; icon: "grid" | "clock" | "calendar" | "plan" | "palm" | "team" | "user" | "building"; match: (p: string) => boolean };

/** Desktop: feste Leiste links. Handy und Tablet: Leiste unten mit hervorgehobenem Stempeln. */
export function AppNav({ lead, firma }: { lead: boolean; firma?: boolean }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const items: Item[] = [
    { href: "/app", label: "Übersicht", icon: "grid", match: (p) => p === "/app" },
    { href: "/app/zeit", label: "Stempeln", icon: "clock", match: (p) => p === "/app/zeit" || p.startsWith("/app/zeit/eintrag") },
    { href: "/app/zeit/monat", label: "Monat", icon: "calendar", match: (p) => p.startsWith("/app/zeit/monat") },
    { href: "/app/plan", label: "Dienstplan", icon: "plan", match: (p) => p.startsWith("/app/plan") },
    { href: "/app/abwesenheit", label: "Urlaub", icon: "palm", match: (p) => p.startsWith("/app/abwesenheit") },
    ...(lead ? [{ href: "/app/zeit/team", label: "Team", icon: "team" as const, match: (p: string) => p.startsWith("/app/zeit/team") }] : []),
    ...(firma ? [{ href: "/app/firma", label: "Firma", icon: "building" as const, match: (p: string) => p.startsWith("/app/firma") || p.startsWith("/app/mitarbeiter") }] : []),
    { href: "/app/konto", label: "Konto", icon: "user", match: (p) => p.startsWith("/app/konto") },
  ];
  const current = items.find((i) => i.match(path))?.href;
  // Handy: der aktive Punkt soll in der Leiste sichtbar sein
  useEffect(() => { if (!current) return; nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" }); }, [current]);
  return (
    <nav ref={nav} className="rail" aria-label="App">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={`rail-item${i.href === "/app/zeit" ? " main" : ""}`} aria-current={i.match(path) ? "page" : undefined}>
          <Icon name={i.icon} /><span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}
