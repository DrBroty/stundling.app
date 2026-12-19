import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";
import { cookies, headers } from "next/headers";
import { urls, zoneOf } from "@/lib/hosts";
import splashDevices from "../../scripts/splash-devices.json";

// iOS-Startbilder: je Gerätegröße hell und dunkel (erzeugt von scripts/pwa-assets.cjs)
const startupImage = splashDevices.flatMap((d) =>
  (["hell", "dunkel"] as const).map((mode) => ({
    url: `/splash/${d.w * d.r}x${d.h * d.r}-${mode}.png`,
    media: `(device-width: ${d.w}px) and (device-height: ${d.h}px) and (-webkit-device-pixel-ratio: ${d.r}) and (orientation: portrait) and (prefers-color-scheme: ${mode === "hell" ? "light" : "dark"})`,
  })),
);

const DESCRIPTION = "Digitale Arbeitszeiterfassung für kleine und mittlere Betriebe: stempeln per Handy, Tablet oder PC, auch ohne Netz. Mit Pausen, Monatsübersicht, Überstundenkonto, Dienstplan und Urlaub.";

const baseMetadata: Metadata = {
  metadataBase: new URL(urls().web),
  title: { default: "Stundling", template: "%s · Stundling" },
  description: DESCRIPTION,
  applicationName: "Stundling",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Stundling", statusBarStyle: "default", startupImage },
  formatDetection: { telephone: false },
  openGraph: { type: "website", locale: "de_DE", siteName: "Stundling", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Stundling: Arbeitszeit erfassen, ohne Zettel" }] },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
  other: { "apple-mobile-web-app-capable": "yes" },
};

/** Auf der Terminal-Adresse ist es eine eigene App: eigener Name, Icon und Manifest (der Proxy liefert dort terminal.webmanifest). */
export async function generateMetadata(): Promise<Metadata> {
  if (zoneOf((await headers()).get("host")) !== "terminal") return baseMetadata;
  return {
    ...baseMetadata,
    title: { default: "Stundling Stempeluhr", template: "%s · Stundling" },
    description: "Stempeluhr für das Tablet im Betrieb.",
    robots: { index: false, follow: false },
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
    { media: "(prefers-color-scheme: dark)", color: "#121c1b" },
  ],
};

/**
 * Gemeinsame Hülle für alle Bereiche: nur <html> und <body>.
 * Kopf und Fuß der Website liegen in (site)/layout.tsx, die App-Hülle in app/layout.tsx,
 * die Tablet-Stempeluhr (terminal) läuft ohne beides im Vollbild.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Bewusst kein Preload für Nunito: gemessen verschlechtert er LCP (konkurriert mit dem CSS). Die Ersatzschrift
  // „Nunito Fallback“ in globals.css hat angepasste Maße, deshalb springt beim Nachladen nichts (CLS ≈ 0).
  const zone = zoneOf((await headers()).get("host"));
  if (zone === "terminal") {
    return (
      <html lang="de" data-theme="light">
        <body className="terminal-host">
          {children}
          <RegisterSW />
        </body>
      </html>
    );
  }
  const t = (await cookies()).get("theme")?.value;
  const theme = t === "light" || t === "dark" ? t : undefined;
  return (
    <html lang="de" data-theme={theme}>
      <body>
        <a className="skip-link" href="#inhalt">Zum Inhalt springen</a>
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
