import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";
import { currentUser } from "@/lib/session";
import { logoutAction } from "./actions";

export const metadata: Metadata = {
  title: { default: "Stundling", template: "%s · Stundling" },
  description: "Arbeitszeit, Dienstplan und Urlaub für Ihr Team.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1116" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="de">
      <body>
        <header className="top">
          <Link href="/" className="brand"><Image src="/icon.svg" alt="" width={32} height={32} unoptimized />Stundling</Link>
          <nav className="row" aria-label="Hauptmenü">
            {user ? (
              <>
                <Link className="btn small" href="/app">Zur App</Link>
                <form action={logoutAction}><button className="small ghost">Abmelden</button></form>
              </>
            ) : (
              <>
                <Link className="btn small ghost" href="/login">Anmelden</Link>
                <Link className="btn small primary" href="/register">Firma anlegen</Link>
              </>
            )}
          </nav>
        </header>
        <main id="inhalt">{children}</main>
        <footer>
          <span className="brand-sm"><Image src="/icon.svg" alt="" width={20} height={20} unoptimized />Stundling</span>
          <span className="row foot-links"><Link href="/impressum">Impressum</Link><Link href="/datenschutz">Datenschutz</Link><a href="https://github.com/DrBroty/stundling.app">Quellcode (AGPL-3.0)</a></span>
        </footer>
        <RegisterSW />
      </body>
    </html>
  );
}
