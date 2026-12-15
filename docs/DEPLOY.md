# Deploy (Blau/Grün)

Jeder Commit auf `main` geht automatisch live, wenn die CI grün ist.

**Ablauf:** PR → Merge auf `main` → CI (Lint, Typecheck, Tests, Build, Docker-Build) → Branch `live` wird gesetzt →
Server holt `live` (Timer, jede Minute, per Deploy-Key) → Sicherung → Migration → neue Farbe bauen →
`/api/health` prüfen → Caddy umschalten → alte Farbe entfernen. Bei Fehler bleibt die alte Version online.

## Einmal einrichten (Server `178.104.102.124`, als root)
1. Docker installieren: `curl -fsSL https://get.docker.com | sh`
2. `curl -fsSL https://raw.githubusercontent.com/DrBroty/stundling.app/main/deploy/einrichten.sh | sh`
   Es zeigt einen öffentlichen Schlüssel. Bei GitHub unter *Settings → Deploy keys* eintragen, **ohne** Schreibrecht.
3. Das Skript noch einmal starten (klont nach `/opt/stundling`, legt `.env` an, aktiviert den Timer).
4. In `/opt/stundling/.env` `EMAIL_SMTP_URL` eintragen. `DATA_KEY` wird angelegt, getrennt sichern ([VERSCHLUESSELUNG.md](VERSCHLUESSELUNG.md)).
5. Erster Deploy von Hand: `sh /opt/stundling/deploy/update.sh`. Danach läuft alles automatisch.

## Befehle
| Was | Befehl |
|---|---|
| Stand ansehen | `sh deploy/blau-gruen.sh status`, `curl https://mein.stundling.app/api/health` (Feld `commit`) |
| Log | `journalctl -u stundling-deploy -n 100` |
| Von Hand updaten | `sh deploy/update.sh` |
| Zurück auf vorige Version | `sh deploy/blau-gruen.sh zurueck` (Datenbank bleibt auf neuem Stand) |
| Sicherungen | `/opt/stundling/backups` (vor jedem Update, letzte 14) |

## Regeln
- **Schema nur hinzufügen** (alte und neue Version laufen kurz zusammen auf derselben DB). Nichts umbenennen oder löschen, sonst in zwei Schritten über zwei Versionen.
- Ein fehlgeschlagener Commit wird nicht endlos wiederholt: nächster Commit oder `sh deploy/update.sh`.
- `.env` liegt nur auf dem Server, nie im Repo. Der Deploy-Key ist nur lesend.
- Postgres ist nicht aus dem Internet erreichbar. Offene Ports: 80/443.

## Support (support.stundling.app)
Läuft als eigenes Compose-Projekt aus dem Repo `stundling.support` (Ordner `/opt/stundling-support`, eigene Datenbank).
Dieser Caddy leitet `support.stundling.app` an den Container `support:3300` im Netz `stundling_default` weiter.
Einrichtung und Betrieb: `docs/EINRICHTUNG.md` im Repo `stundling.support`.
