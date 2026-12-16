import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";
import { currentUser } from "@/lib/session";
import { cookies, headers } from "next/headers";
import { isDemoMode, urls, zoneOf } from "@/lib/hosts";
import "./demo/demo.css";
import { logoutAction, themeAction } from "./actions";
import splashDevices from "../../scripts/splash-devices.json";

// iOS-Startbilder: je Gerätegröße hell und dunkel (erzeugt von scripts/pwa-assets.cjs)
const startupImage = splashDevices.flatMap((d) =>
  (["hell", "dunkel"] as const).map((mode) => ({
    url: `/splash/${d.w * d.r}x${d.h * d.r}-${mode}.png`,
    media: `(device-width: ${d.w}px) and (device-height: ${d.h}px) and (-webkit-device-pixel-ratio: ${d.r}) and (orientation: portrait) and (prefers-color-scheme: ${mode === "hell" ? "light" : "dark"})`,
  })),
);

const baseMetadata: Metadata = {
  title: { default: "Stundling", template: "%s · Stundling" },
  description: "Arbeitszeit, Dienstplan und Urlaub für Ihr Team.",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Stundling", statusBarStyle: "default", startupImage },
  formatDetection: { telephone: false },
  other: { "apple-mobile-web-app-capable": "yes" },
};

/** Auf der Terminal-Adresse ist es eine eigene App: eigener Name, Icon und Manifest (der Proxy liefert dort terminal.webmanifest). */
export async function generateMetadata(): Promise<Metadata> {
  if (zoneOf((await headers()).get("host")) !== "terminal") return baseMetadata;
  return {
    ...baseMetadata,
    title: { default: "Stundling Stempeluhr", template: "%s · Stundling" },
    description: "Stempeluhr für das Tablet im Betrieb.",
    icons: { icon: [{ url: "/terminal-icon.svg", type: "image/svg+xml" }, { url: "/terminal-icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/terminal-apple-touch-icon.png" },
    appleWebApp: { capable: true, title: "Stempeluhr", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // nötig, damit env(safe-area-inset-*) auf dem iPhone greift
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#172120" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const zone = zoneOf((await headers()).get("host"));
  if (zone === "terminal") {
    // Stempeluhr: Vollbild ohne Kopf und Fuß, keine Personen-Anmeldung auf dieser Adresse
    return (
      <html lang="de" data-theme="light">
        <body className="terminal-host">
          <main id="inhalt" className="terminal-main">{children}</main>
          <RegisterSW />
        </body>
      </html>
    );
  }
  const user = await currentUser();
  const u = urls();
  const t = (await cookies()).get("theme")?.value;
  const theme = t === "light" || t === "dark" ? t : "auto";
  const label = { auto: "Automatisch (Gerät)", light: "Hell", dark: "Dunkel" }[theme];
  return (
    <html lang="de" data-theme={theme === "auto" ? undefined : theme}>
      <body>
        <header className="top">
          <Link href="/" className="brand"><Image src="/icon.svg" alt="" width={32} height={32} unoptimized />Stundling</Link>
          {isDemoMode() && <span className="demo-tag" title="Erfundene Daten, jede Nacht zurückgesetzt">Demo</span>}
          <nav className="row" aria-label="Hauptmenü">
            <form action={themeAction}>
              <button className="small ghost theme-btn" title={`Darstellung: ${label}. Klicken zum Wechseln.`} aria-label={`Darstellung: ${label}. Wechseln.`}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {theme === "light" && <path d="M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />}
                  {theme === "dark" && <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z" />}
                  {theme === "auto" && <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 3v18M12 3a9 9 0 0 1 0 18" />}
                </svg>
              </button>
            </form>
            {user ? (
              <>
                <Link className="btn small hide-t to-app" href="/app">Zur App</Link>
                <form action={logoutAction}><button className="small ghost logout">Abmelden</button></form>
              </>
            ) : (
              <>
                <Link className="btn small ghost hide-m" href={`${u.web}/#funktionen`}>Funktionen</Link>
                <a className="btn small ghost hide-m" href={u.demo}>Demo</a>
                <Link className="btn small ghost hide-m" href="/support">Support</Link>
                <Link className="btn small ghost" href="/login">Anmelden</Link>
                <Link className="btn small primary hide-s" href="/register">Firma anlegen</Link>
              </>
            )}
          </nav>
        </header>
        <main id="inhalt">{children}</main>
        <footer>
          <div className="foot-grid">
            <div className="foot-brand">
              <span className="brand-sm"><Image src="/icon.svg" alt="" width={24} height={24} unoptimized />Stundling</span>
              <p>Arbeitszeit für Teams. Gehostet in der EU.</p>
            </div>
            <nav aria-label="Produkt">
              <h2>Produkt</h2>
              <Link href={user ? "/app" : "/login"}>{user ? "Zur App" : "Anmelden"}</Link>
              {!user && <Link href="/register">Firma anlegen</Link>}
              <Link href="/support">Support</Link>
              <a href="https://status.stundling.app">Status</a>
            </nav>
            <nav aria-label="Rechtliches">
              <h2>Rechtliches</h2>
              <Link href="/impressum">Impressum</Link>
              <Link href="/datenschutz">Datenschutz</Link>
            </nav>
            <nav aria-label="Kontakt">
              <h2>Kontakt</h2>
              <a href="mailto:kontakt@stundling.app">kontakt@stundling.app</a>
              <a href="https://github.com/DrBroty/stundling.app">Quellcode (AGPL-3.0)</a>
            </nav>
          </div>
          <p className="foot-copy">© {new Date().getFullYear()} Stundling</p>
        </footer>
        <RegisterSW />
      </body>
    </html>
  );
}
