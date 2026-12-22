/** Ziel nach der Anmeldung. Nur Pfade in dieser App, alles andere führt zur Übersicht. */
export function safeNext(next: string | null | undefined, fallback = "/app"): string {
  if (!next?.startsWith("/")) return fallback;
  const base = "https://app.invalid";
  if (!URL.canParse(next, base)) return fallback;
  const u = new URL(next, base);
  if (u.origin !== base || u.pathname.startsWith("//")) return fallback;
  return u.pathname + u.search + u.hash;
}
