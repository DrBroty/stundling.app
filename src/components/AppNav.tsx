"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";

type Item = { href: string; label: string; icon: "grid" | "clock" | "calendar" | "plan" | "palm" | "team" | "user"; match: (p: string) => boolean };

/** Desktop: feste Leiste links. Handy und Tablet: Leiste unten mit hervorgehobenem Stempeln. */
export function AppNav({ lead }: { lead: boolean }) {
  const path = usePathname();
  const items: Item[] = [
    { href: "/app", label: "Übersicht", icon: "grid", match: (p) => p === "/app" },
    { href: "/app/zeit", label: "Stempeln", icon: "clock", match: (p) => p === "/app/zeit" || p.startsWith("/app/zeit/eintrag") },
    { href: "/app/zeit/monat", label: "Monat", icon: "calendar", match: (p) => p.startsWith("/app/zeit/monat") },
    { href: "/app/plan", label: "Dienstplan", icon: "plan", match: (p) => p.startsWith("/app/plan") },
    { href: "/app/abwesenheit", label: "Urlaub", icon: "palm", match: (p) => p.startsWith("/app/abwesenheit") },
    ...(lead ? [{ href: "/app/zeit/team", label: "Team", icon: "team" as const, match: (p: string) => p.startsWith("/app/zeit/team") }] : []),
    { href: "/app/konto", label: "Konto", icon: "user", match: (p) => p.startsWith("/app/konto") },
  ];
  return (
    <nav className="rail" aria-label="App">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={`rail-item${i.href === "/app/zeit" ? " main" : ""}`} aria-current={i.match(path) ? "page" : undefined}>
          <Icon name={i.icon} /><span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}
