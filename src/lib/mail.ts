// Platzhalter: E-Mail-Versand kommt mit einem späteren Meilenstein (SMTP/Hetzner).
// Bis dahin wird der Einladungslink in der Oberfläche angezeigt und geloggt.
export function inviteLink(token: string): string {
  const base = process.env.APP_URL ?? "http://localhost:3000";
  return `${base}/invite/${token}`;
}
