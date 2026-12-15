# Tablet-Stempeluhr

1. Inhaber/Leitung: Firma → Terminals → Terminal anlegen. Der Koppel-Link erscheint einmal und gilt 30 Minuten.
2. Auf dem Tablet den Link öffnen und „Dieses Gerät als Terminal verwenden“ drücken. Danach zeigt `/terminal` dauerhaft den QR-Code (Tipp: Seite zum Home-Bildschirm hinzufügen, Bildschirmsperre aus).
3. Mitarbeiter scannen mit der Handy-Kamera, melden sich bei Bedarf an und bestätigen.

Sicherheit: Code zufällig (192 Bit), nur als Hash gespeichert, einmal einlösbar, 2 Minuten gültig, es gilt immer nur der neueste Code eines Terminals. Das Tablet hat einen eigenen Geräteschlüssel (Cookie, nur als Hash gespeichert), sperrbar. Eingelöst wird nur von angemeldeten Mitgliedern der Firma, die Zeit setzt der Server (`device_id` = `terminal:<id>`).
