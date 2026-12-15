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
