import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";

export const metadata: Metadata = {
  title: { default: "Stundling", template: "%s · Stundling" },
  description: "Arbeitszeit, Dienstplan und Urlaub für Ihr Team.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0e1116" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>
        <header className="top">
          <Link href="/" className="brand"><Image src="/icon.svg" alt="" width={28} height={28} unoptimized />Stundling</Link>
        </header>
        <main>{children}</main>
        <footer>
          <Link href="/impressum">Impressum</Link> · <Link href="/datenschutz">Datenschutz</Link> · <a href="https://github.com/DrBroty/stundling.app">Quellcode (AGPL-3.0)</a>
        </footer>
        <RegisterSW />
      </body>
    </html>
  );
}
