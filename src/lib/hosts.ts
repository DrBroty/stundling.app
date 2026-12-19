/**
 * Welche Adresse hat die Anfrage getroffen? Daraus folgt, was dort erlaubt ist:
 *   web      stundling.app           Werbung, Preise, Rechtliches
 *   app      mein.stundling.app      die App für alle (Anmeldung, Leitung, Mitarbeiter)
 *   terminal terminal.stundling.app  Tablet-Stempeluhr (eigene Kopplung, eigener Cookie, keine Personen-Anmeldung)
 *   demo     demo.stundling.app      Demo mit eigener Datenbank (eigener Container, DEMO_MODE=1)
 *   other    localhost, Tests        keine Einschränkung
 * Läuft der Container mit DEMO_MODE=1, ist ALLES dort Demo, egal welcher Host ankommt.
 */
type Env = Record<string, string | undefined>;
export type Zone = "web" | "app" | "terminal" | "demo" | "other";

const norm = (h: string | null | undefined) => (h ?? "").split(":")[0].trim().toLowerCase();
const fromUrl = (u: string | undefined) => {
  try { return u ? new URL(u).hostname.toLowerCase() : ""; } catch { return ""; }
};

export const isDemoMode = () => process.env.DEMO_MODE === "1";

export function zoneOf(host: string | null | undefined, env: Env = process.env): Zone {
  if (env.DEMO_MODE === "1") return "demo";
  const h = norm(host);
  if (!h) return "other";
  const terminal = norm(env.TERMINAL_HOST) || fromUrl(env.TERMINAL_URL);
  const demo = norm(env.DEMO_HOST) || fromUrl(env.DEMO_URL);
  const app = norm(env.APP_HOST) || fromUrl(env.APP_URL);
  const web = norm(env.WEB_HOST);
  if (terminal && h === terminal) return "terminal";
  if (demo && h === demo) return "demo";
  if (app && h === app) return "app";
  if (web && (h === web || h === `www.${web}`)) return "web";
  return "other";
}

const strip = (u: string) => u.replace(/\/$/, "");
const host = (name: string | undefined, fallback: string) => (name ? `https://${name}` : fallback);

/** Adressen der anderen Bereiche. Ohne Einstellung (lokal) bleibt alles auf der eigenen Adresse. */
export function urls(env: Env = process.env) {
  const app = strip(env.APP_URL ?? "http://localhost:3000");
  return {
    app,
    web: strip(env.WEB_URL ?? host(env.WEB_HOST, app)),
    terminal: strip(env.TERMINAL_URL ?? host(env.TERMINAL_HOST, app)),
    demo: strip(env.DEMO_URL ?? host(env.DEMO_HOST, `${app}/demo`)),
  };
}

/** Regeln je Zone. `null` = durchlassen, sonst was passieren soll. */
export type Verdict = null | { redirect: string } | { rewrite: string } | { status: number };

const staticPath = /\.(?:png|svg|ico|webmanifest|js|json|woff2?|txt|xml|webp|jpg|css)$/i;
const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

const terminalUrl = (u: { terminal: string }, path: string) => `${u.terminal}${path.slice("/terminal".length) || "/"}`;

export function decide(zone: Zone, path: string, method: string, hasSession: boolean, u = urls()): Verdict {
  const read = method === "GET" || method === "HEAD";
  // Ohne eigene Adressen (lokal) bleibt alles auf einer Adresse, sonst gäbe es Schleifen.
  const demoSeparate = u.demo !== `${u.app}/demo`;
  const terminalSeparate = u.terminal !== u.app;
  if (path.startsWith("/_next/") || path === "/api/health") return null;
  if (zone === "terminal") {
    // Auf der Terminal-Adresse ist die Stempeluhr die Startseite: terminal.stundling.app/ (ohne /terminal)
    if (path === "/") return { rewrite: "/terminal" };
    if (path === "/manifest.webmanifest") return { rewrite: "/terminal.webmanifest" }; // eigene App: Name, Icon, Vollbild
    if (under(path, "/koppeln")) return { rewrite: `/terminal${path}` };
    if (under(path, "/terminal")) return { redirect: path.slice("/terminal".length) || "/" };
    if (under(path, "/api/terminal")) return null;
    if (staticPath.test(path) || path.startsWith("/splash/") || path.startsWith("/fonts/")) return null;
    return { status: 404 };
  }
  if (zone === "app") {
    // Übersicht liegt auf mein.stundling.app/ (URL ohne /app). Die Seite selbst ist intern /app.
    if (path === "/") return hasSession ? { rewrite: "/app" } : { redirect: "/login" };
    if (path === "/app" && hasSession && read) return { redirect: "/" };
    if (under(path, "/demo") && demoSeparate) return { redirect: `${u.demo}/` };
    if (under(path, "/terminal") && terminalSeparate) return { redirect: terminalUrl(u, path) };
    if (under(path, "/api/terminal") && terminalSeparate) return { status: 404 };
    return null;
  }
  if (zone === "web") {
    if (under(path, "/demo") && demoSeparate) return { redirect: `${u.demo}/` };
    if (under(path, "/terminal") && terminalSeparate) return { redirect: terminalUrl(u, path) };
    if (under(path, "/api/terminal") && terminalSeparate) return { status: 404 };
    return null;
  }
  if (zone === "demo") {
    // Keine echten Anmeldungen, keine Zahlung, keine Konto-Änderungen. Eingang nur über /demo.
    // Die Demo-Startseite ist demo.stundling.app/ (ohne /demo)
    if (path === "/") return { rewrite: "/demo" };
    if (path === "/demo") return { redirect: "/" };
    if (path === "/abgemeldet" || ["/login", "/register", "/forgot", "/invite", "/reset"].some((b) => under(path, b))) return { redirect: "/" };
    if (under(path, "/api/passkey") || under(path, "/api/stripe") || under(path, "/abo")) return { status: 404 };
    if (under(path, "/terminal") || under(path, "/api/terminal")) return { status: 404 };
    if (under(path, "/app/konto") && !read) return { status: 403 };
    return null;
  }
  return null;
}
