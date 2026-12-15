# Verschlüsselung sensibler Felder

Verschlüsselt (AES-256-GCM, Schlüssel nur in `/opt/stundling/.env`, nie in der Datenbank):
Adresse, PLZ, Ort, Telefon, Geburtsdatum (`users.pii_enc`) sowie Notiz und Attest-Hinweis von Krankmeldungen (`absences.med_enc`).
Jeder Wert ist an seine Zeile gebunden: in eine andere Zeile kopiert, lässt er sich nicht lesen.

## Schlüssel erzeugen und eintragen (einmal, VOR dem Update)
```sh
openssl rand -base64 32
```
Ausgabe in `/opt/stundling/.env` eintragen:
```
DATA_KEY=<Ausgabe>
DATA_KEY_VERSION=1
```
**Schlüssel zusätzlich getrennt sichern** (Passwort-Manager). Ohne ihn sind die Daten nicht lesbar, auch nicht aus einem Backup.

## Ohne Schlüssel
Die App startet nicht, die Migration bricht ab, der Deploy bleibt auf der alten Version. Es gibt keinen Klartext-Ersatz.

## Bestandsdaten
`scripts/migrate.ts` verschlüsselt nach der Migration alle vorhandenen Daten (wiederholbar, in einer Transaktion).
Die Klartext-Spalten werden dabei geleert. Die Spalten selbst bleiben (Schema nur hinzufügen), sie fallen in einer späteren Version weg.

## Schlüssel wechseln (Rotation)
1. Neuen Schlüssel erzeugen. `DATA_KEY_V1=<alter Schlüssel>`, `DATA_KEY=<neuer>`, `DATA_KEY_VERSION=2` eintragen.
2. Deploy (oder `docker compose run --rm migrate`): alle Werte werden mit Version 2 neu verschlüsselt.
3. Danach darf `DATA_KEY_V1` weg, aber erst, wenn kein Backup mit Version 1 mehr gebraucht wird.

## Grenzen
Nicht verschlüsselt: Namen, E-Mail, Arbeitszeiten, Schichten, Firmenadresse (werden gesucht, sortiert, berechnet).
Verschlüsselte Backups: geplant für 1.1.
