# Push-Benachrichtigungen

Ohne `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY` in `/opt/stundling/.env` ist alles aus (Konto → Mitteilungen zeigt „noch nicht eingerichtet“).

## Einrichten
1. Schlüssel erzeugen: `bunx web-push generate-vapid-keys`
2. In `.env` eintragen: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, optional `VAPID_SUBJECT` (Standard `mailto:kontakt@stundling.app`). Den privaten Schlüssel nie weitergeben.
3. Deploy. Danach schaltet jede Person unter Konto → Mitteilungen ihr Gerät ein.

## Was verschickt wird
- Dienstplan veröffentlicht (an die betroffenen Personen)
- Urlaub genehmigt oder abgelehnt
- Erinnerung: Schicht hat vor 10 bis 60 Minuten begonnen, keine Stempelzeit, kein Urlaub (läuft jede Minute im Server, `src/instrumentation.ts`, Doppelte verhindert `push_log`)
- Unterbesetzung (an Leitung/Inhaber, beim Veröffentlichen einer Woche)

Jede Art lässt sich pro Person abschalten. iPhone: nur in der installierten App (iOS 16.4 oder neuer).
