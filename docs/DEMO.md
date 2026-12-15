# Demo (demo.stundling.app)

Öffentliche Demo mit erfundenen Daten (Kita Sonnenkäfer). **Eigene Datenbank, eigener Postgres, eigener Schlüssel**:
keine Verbindung zu Kundendaten. Der Demo-Container bekommt kein `env_file`, also weder Mail-, Stripe- noch Produktionsschlüssel.

- Container `app-demo` + `postgres-demo` (Compose, Volume `pgdata-demo`), Image = die aktuelle App (`DEMO_MODE=1`).
- Einstieg `demo.stundling.app/` (intern `/demo`): zwei Knöpfe, Leitung (Anja) oder Mitarbeiterin (Lea). Keine echte Anmeldung, keine Registrierung, keine Zahlung, Konto nicht änderbar (siehe `decide()` in `src/lib/hosts.ts`).
- Daten: `src/lib/demo.ts` (7 Personen, Dienstplan 2 Wochen, 10 Arbeitstage Zeiten, Urlaub, Krankmeldung). Zurücksetzen: Schema löschen, migrieren, neu füllen.
- Zurückgesetzt wird **bei jedem Deploy** und **jede Nacht um 3:30 Uhr** (systemd-Timer `stundling-demo-reset`, wird vom Deploy installiert). Von Hand: `sh deploy/demo-reset.sh`.
- Schlüssel (`DEMO_POSTGRES_PASSWORD`, `DEMO_APP_DB_PASSWORD`, `DEMO_DATA_KEY`) legt `deploy/blau-gruen.sh` beim ersten Mal selbst in `.env` an. Sie schützen nur erfundene Daten.
- Ein Fehler bei der Demo stoppt das Deploy der App nie.
- Nicht in Suchmaschinen (`X-Robots-Tag: noindex`).
- Alle Besucher teilen sich dieselben Daten. Deshalb steht ein Hinweis in der Kopfzeile.

# Adressen

| Adresse | Zweck |
|---|---|
| `stundling.app` | Webseite (Werbung, Preise, Rechtliches). Anmelde-Seiten leiten zu `mein.` |
| `mein.stundling.app` | die App für alle. `/` leitet zu Login oder App |
| `terminal.stundling.app` | Tablet-Stempeluhr, siehe [TERMINAL.md](TERMINAL.md) |
| `demo.stundling.app` | Demo, siehe oben |
| `status.`, `support.` | Statusseite, Support (eigene Repos) |

Uptime-Kuma-Monitore (Seite „stundling“): `https://terminal.stundling.app/api/health`, `https://demo.stundling.app/api/health`.
