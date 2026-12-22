# Tablet-Stempeluhr

1. Inhaber/Leitung: Firma → Terminals → Terminal anlegen. Der Koppel-Link erscheint einmal und gilt 30 Minuten.
2. Auf dem Tablet den Link öffnen und „Dieses Gerät als Terminal verwenden“ drücken. Danach zeigt `/terminal` dauerhaft den QR-Code (Tipp: Seite zum Home-Bildschirm hinzufügen, Bildschirmsperre aus).
3. Mitarbeiter scannen mit der Handy-Kamera, melden sich bei Bedarf an und bestätigen.

Sicherheit: Code zufällig (192 Bit), nur als Hash gespeichert, einmal einlösbar, 2 Minuten gültig, es gilt immer nur der neueste Code eines Terminals. Das Tablet hat einen eigenen Geräteschlüssel (Cookie, nur als Hash gespeichert), sperrbar. Eingelöst wird nur von angemeldeten Mitgliedern der Firma, die Zeit setzt der Server (`device_id` = `terminal:<id>`).

## Standortprüfung (Geofence, 0.0.9.8)

- Je Terminal einstellbar (Firma → Terminals → „Standortprüfung“): **Aus**, **Hinweis** (stempelt trotzdem, Notiz im Eintrag: „Stempeluhr: außerhalb des Standorts“ oder „Standort nicht geprüft“) oder **Pflicht** (nur am Terminal, der Code bleibt bei Fehlschlag gültig).
- Standort des Terminals: Leitung öffnet die Seite am Tablet und drückt „Aktuellen Standort übernehmen“. Radius 20 bis 2000 m (Voreinstellung 150 m).
- Das Handy schickt seine Position beim Bestätigen. Der Server (`terminal_redeem_geo`, SQL) vergleicht und **speichert keine Koordinaten der Mitarbeiter**. Toleranz: gemeldete Genauigkeit, höchstens 200 m.
- Ehrlich: Die Position kommt vom Gerät und lässt sich fälschen. Es ist ein Hinweis, kein Beweis. Bei Betriebsrat vorher abstimmen.
- `Permissions-Policy` erlaubt `geolocation=(self)`, sonst blockiert der Browser die Abfrage.

## PIN-Stempeln (0.0.9.9)

- Für Leute ohne Smartphone. Je Terminal einschaltbar (Firma → Terminals → „PIN-Stempeln“), standardmäßig aus.
- PIN: sechs Ziffern, vom System zufällig vergeben, nur einmal sichtbar. Erzeugen: Leitung unter Mitarbeiter, oder die Person selbst unter Konto → Sicherheit. Eine neue PIN macht die alte ungültig.
- Gespeichert wird nur ein HMAC (Schlüssel `PIN_KEY`, sonst `DATA_KEY`; Schlüsselwechsel macht alle PINs ungültig). Die App kann den Hash nicht lesen.
- Schutz vor Raten: 5 Fehlversuche sperren das Terminal 15 Minuten für PINs (auch für richtige), zusätzlich Ratenbegrenzung. Der QR-Code geht weiter.
- Doppelt getippt: Dieselbe Person kann innerhalb von 5 Sekunden nicht ein- und wieder ausstempeln, die erste Buchung wird bestätigt.
- Uhrzeit und Ablauf der Codes richten sich nach dem Server, nicht nach der Tablet-Uhr.
- Ehrlich: Eine PIN ist schwächer als der QR-Code mit Login (Zuschauen, Weitergeben). Die Zeit setzt trotzdem der Server, `device_id` = `terminal:<id>`.

## Eigene Adresse (0.0.16.0)

Die Stempeluhr läuft unter `terminal.stundling.app` (gleicher Container wie die App, Host-Regeln in `src/lib/hosts.ts`, `src/proxy.ts`).
- Der Geräteschlüssel (Cookie) gilt nur dort. Auf der Terminal-Adresse gibt es keine Personen-Anmeldung, nur `/` (Stempeluhr), `/koppeln/<token>` und `/api/terminal/…`. Alles andere antwortet 404.
- Koppel-Links zeigen auf die Terminal-Adresse. Der QR-Code zeigt weiter auf `mein.stundling.app/s/<code>` (Mitarbeiter melden sich dort an).
- **Bestehende Tablets müssen einmal neu gekoppelt werden** (Firma → Terminals → neuer Koppel-Link), weil der alte Cookie nur auf `mein.` galt.
- `/terminal` auf `mein.` und `stundling.app` leitet zur Terminal-Adresse weiter. Auf der Terminal-Adresse ist die Stempeluhr die Startseite (`terminal.stundling.app/`, alte Pfade `/terminal…` leiten um).
