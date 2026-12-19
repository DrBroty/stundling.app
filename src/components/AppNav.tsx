"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { BrandMark } from "./Brand";

type Item = { href: string; label: string; icon: IconName; match: (p: string) => boolean; more?: boolean };

export type ShellInfo = { name: string; initials: string; company?: string; role?: string; companies: number };

/**
 * Navigation der App, eine Liste für alle Größen:
 * - Handy: Leiste unten mit fünf Plätzen, Stempeln in der Mitte, der Rest unter „Mehr“. Oben eine schmale Kopfzeile.
 * - Tablet: schmale Leiste links (Icon mit Beschriftung darunter).
 * - Desktop: breite Seitenleiste mit Firma, Beschriftungen und Konto.
 */
export function AppNav({ lead, firma, running, info, logout }: { lead: boolean; firma?: boolean; running?: boolean; info: ShellInfo; logout: (f: FormData) => void | Promise<void> }) {
  const path = usePathname();
  const terminals = useSearchParams().get("ansicht") === "terminals";
  const [open, setOpen] = useState(false);
  const items: Item[] = [
    { href: "/app", label: "Übersicht", icon: "home", match: (p) => p === "/app" || p === "/" },
    { href: "/app/zeit", label: "Stempeln", icon: "clock", match: (p) => p === "/app/zeit" || p.startsWith("/app/zeit/eintrag") },
    { href: "/app/kalender", label: "Kalender", icon: "calendar", match: (p) => p.startsWith("/app/kalender") || p.startsWith("/app/zeit/monat") },
    { href: "/app/plan", label: "Dienstplan", icon: "plan", match: (p) => p.startsWith("/app/plan") },
    { href: "/app/abwesenheit", label: "Urlaub", icon: "palm", match: (p) => p.startsWith("/app/abwesenheit"), more: true },
    ...(lead ? [{ href: "/app/team", label: "Team", icon: "team" as const, match: (p: string) => p.startsWith("/app/team") || p.startsWith("/app/zeit/team") || p.startsWith("/app/zeit/kosten") || p.startsWith("/app/zeit/protokoll") || p.startsWith("/app/mitarbeiter"), more: true }] : []),
    ...(firma ? [{ href: "/app/heute", label: "Heute", icon: "monitor" as const, match: (p: string) => p.startsWith("/app/heute") || (p.startsWith("/app/firma") && terminals), more: true }] : []),
    { href: "/app/einstellungen", label: "Einstellungen", icon: "gear", match: (p) => p.startsWith("/app/einstellungen") || p.startsWith("/app/konto") || (p.startsWith("/app/firma") && !terminals), more: true },
  ];
  const extras = items.filter((i) => i.more);
  const moreActive = extras.some((i) => i.match(path));
  const company = info.company ? <>{info.company}{info.companies > 1 && <small> und {info.companies - 1} weitere</small>}</> : "Keine Firma";

  return (
    <>
      <header className="app-top">
        <Link href="/app" className="app-top-brand" aria-label="Stundling, zur Übersicht"><BrandMark size={28} /></Link>
        <span className="app-top-company" title={info.company}>{company}</span>
        <Link href="/app/konto" className="avatar avatar-s" aria-label={`Konto von ${info.name}`}>{info.initials}</Link>
      </header>

      <nav className="rail" aria-label="App">
        <Link href="/app" className="rail-brand" aria-label="Stundling, zur Übersicht"><BrandMark size={30} /><span>Stundling</span></Link>
        <div className="rail-company" title={info.company}>
          <strong>{company}</strong>
          {info.role && <span>{info.role}</span>}
        </div>
        <ul className="rail-list">
          {items.map((i) => {
            const live = running && i.href === "/app/zeit";
            return (
              <li key={i.href} className={`${i.href === "/app/zeit" ? "is-main" : ""}${i.more ? " more-only" : ""}`}>
                <Link href={i.href} className="rail-item" aria-current={i.match(path) ? "page" : undefined}>
                  <span className="rail-ico"><Icon name={i.icon} />{live && <i className="live-dot" />}</span>
                  <span className="rail-label">{i.label}</span>
                  {live && <span className="sr-only">(Zeit läuft)</span>}
                </Link>
              </li>
            );
          })}
          <li className="rail-more-li">
            <button type="button" className="rail-item rail-more" aria-current={moreActive ? "page" : undefined} aria-haspopup="dialog" onClick={() => setOpen(true)}>
              <span className="rail-ico"><Icon name="dots" /></span><span className="rail-label">Mehr</span>
            </button>
          </li>
        </ul>
        <div className="rail-foot">
          <Link href="/app/konto" className="rail-account" aria-current={path.startsWith("/app/konto") ? "page" : undefined}>
            <span className="avatar avatar-s" aria-hidden="true">{info.initials}</span>
            <span className="rail-label"><strong>{info.name}</strong><small>Konto</small></span>
          </Link>
          <form action={logout}>
            <button className="rail-logout" title="Abmelden" aria-label="Abmelden"><Icon name="logout" size={20} /><span className="rail-label">Abmelden</span></button>
          </form>
        </div>
      </nav>

      <Dialog open={open} onClose={() => setOpen(false)} title="Mehr" sheet>
        <ul className="more-list">
          {extras.map((i) => (
            <li key={i.href}>
              <Link href={i.href} onClick={() => setOpen(false)} aria-current={i.match(path) ? "page" : undefined}><Icon name={i.icon} />{i.label}</Link>
            </li>
          ))}
          <li>
            <Link href="/app/konto" onClick={() => setOpen(false)} aria-current={path.startsWith("/app/konto") ? "page" : undefined}><Icon name="user" />Konto</Link>
          </li>
        </ul>
        <form action={logout}><button className="more-logout"><Icon name="logout" />Abmelden</button></form>
      </Dialog>
    </>
  );
}
