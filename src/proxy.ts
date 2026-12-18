import { NextResponse, type NextRequest } from "next/server";
import { decide, urls, zoneOf } from "@/lib/hosts";

const SESSION_COOKIE = "stundling_session";

/** Trennt die Adressen (siehe src/lib/hosts.ts). Bei Demo, Terminal, App und /app zusätzlich: nicht in Suchmaschinen. */
export function proxy(req: NextRequest) {
  const host = req.headers.get("host");
  const zone = zoneOf(host);
  // Im Container steht in req.url nur 0.0.0.0:3000. Die echte Adresse kommt von Caddy.
  const origin = host ? `${req.headers.get("x-forwarded-proto") ?? (/^(localhost|127\.|0\.0\.0\.0)/.test(host) ? "http" : "https")}://${host}` : req.nextUrl.origin;
  const { pathname } = req.nextUrl;
  const v = decide(zone, pathname, req.method, !!req.cookies.get(SESSION_COOKIE)?.value, urls());
  let res: NextResponse;
  if (!v) res = NextResponse.next();
  else if ("rewrite" in v) res = NextResponse.rewrite(new URL(v.rewrite + req.nextUrl.search, req.url));
  else if ("redirect" in v) {
    const to = v.redirect.startsWith("http") ? new URL(v.redirect) : new URL(v.redirect, origin);
    if (!to.search) to.search = req.nextUrl.search; // ?fehler=… usw. nicht verlieren
    res = NextResponse.redirect(to, 307);
  }
  else res = new NextResponse("Nicht gefunden", { status: v.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // Nicht in Suchmaschinen: Terminal, Demo, die App-Adresse und angemeldete Bereiche auf jeder Adresse
  if (zone === "terminal" || zone === "demo" || zone === "app" || pathname === "/app" || pathname.startsWith("/app/") || pathname.startsWith("/api/")) res.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (zone === "terminal") res.headers.set("Cache-Control", "no-store");
  res.headers.set("x-zone", zone);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
