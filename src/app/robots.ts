import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { urls, zoneOf } from "@/lib/hosts";

/**
 * robots.txt je Adresse: Die Website (stundling.app) darf gecrawlt werden, ohne angemeldete und
 * persönliche Bereiche. App, Terminal und Demo sind komplett gesperrt (zusätzlich X-Robots-Tag im Proxy).
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const zone = zoneOf((await headers()).get("host"));
  if (zone === "app" || zone === "terminal" || zone === "demo") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/app$", "/app/", "/api/", "/abo", "/invite/", "/reset/", "/s/", "/terminal", "/koppeln/", "/abgemeldet"] },
    sitemap: `${urls().web}/sitemap.xml`,
  };
}
