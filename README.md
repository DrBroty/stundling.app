# Stundling

Arbeitszeit, Dienstplan und Urlaub für Teams. Mandantenfähige PWA (Handy, Tablet, Desktop), Hosting in der EU geplant.
Lizenz: AGPL-3.0. Roadmap: Versionen 0.0.X.X bis zum Feature-Stand 1.0.0.

## Danke
Das Design (Designsystem „Dienstplantafel“, Website und App-Oberfläche) stammt von [Rabe](https://github.com/officialrabe) ([Stundling-Redesign](https://github.com/officialrabe/Stundling-Redesign), AGPL-3.0). Einzige Änderung von uns: eckige Formen statt Pillen. Details: [docs/redesign/BERICHT.md](docs/redesign/BERICHT.md).

## Stand: 0.0.1.0
Registrierung/Login (E-Mail + Passwort, Passkey), Firmen (Mandanten), Rollen (Inhaber, Leitung, Mitarbeiter),
Einladungen per Link (mit E-Mail), Passwort zurücksetzen, PWA (installierbar, Dunkelmodus, Deutsch), Platzhalter für Impressum und Datenschutz.

## Stack
Next.js 16 (App Router), TypeScript, PostgreSQL 16, `pg`, `@simplewebauthn`. Bun als Paketmanager und Skript-Runner, Oxlint als Linter, Vitest für Tests. Kein ORM, SQL-Migrationen in `migrations/`.

## Mandantentrennung
Doppelt abgesichert: App-Logik **und** Postgres Row-Level-Security (`migrations/002_rls.sql`).
- Die App verbindet sich als Rolle `stundling_app` (kein Superuser, kein Eigentümer, `NOBYPASSRLS`).
- Jede Abfrage auf Firmendaten läuft über `asUser(pool, userId, fn)` (`src/lib/db.ts`). Das setzt `app.user_id` nur für die Transaktion.
- Anmeldung und Einladungslinks laufen über gezielte `SECURITY DEFINER`-Funktionen.
- `tests/tenant-isolation.test.ts` belegt: kein Lesen, Schreiben, Ändern oder Löschen über Firmengrenzen, auch mit rohem SQL ohne Filter.
- **Neue Tabellen mit Firmendaten brauchen immer RLS-Policies und einen Isolationstest.**

## Entwicklung
```bash
cp .env.example .env          # Werte anpassen
bun install
bun run db:migrate            # als Eigentümer (DATABASE_MIGRATE_URL); mit APP_DB_PASSWORD wird die App-Rolle aktiviert
bun run dev
bun run test                      # braucht Postgres, siehe TEST_* in tests/helpers.ts
```
Variablen: `DATABASE_URL` (App-Rolle), `DATABASE_MIGRATE_URL` (Eigentümer), `APP_DB_PASSWORD`, `APP_URL` (für Passkeys und Links; `rpID` ist der Hostname).

## Mail
`src/lib/mail.ts`, Versand per SMTP über `EMAIL_SMTP_URL` (Absender `MAIL_FROM`). Ohne Variable wird nur geloggt.
Cloudflare: Domain stundling.app anlegen, Email Sending aktivieren (SPF/DKIM/DMARC), API-Token erstellen.

## Betrieb
`next build` erzeugt `output: standalone`. Start mit `node .next/standalone/server.js`; vorher `.next/static` nach
`.next/standalone/.next/static` und `public` nach `.next/standalone/public` kopieren.

## Repo
Das Repo nutzt SHA-256 als Hash. Lokal `git init --object-format=sha256`. In der CI deshalb eigener Checkout-Schritt.

## Noch offen in diesem Meilenstein
- Impressum/Datenschutz/AVV: Betreiberdaten stehen drin, Texte rechtlich prüfen lassen
- Rate-Limit liegt im Speicher (eine Instanz)

## Releases
Jede neue Version bekommt einen GitHub-Release: Notizen in `docs/releases/vX.Y.Z.W.md` anlegen, dann Tag `vX.Y.Z.W` pushen.
Der Workflow `release.yml` erstellt den Release (bis 1.0.0 als „Pre-release“).
