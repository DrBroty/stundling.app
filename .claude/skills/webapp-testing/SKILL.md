---
name: webapp-testing
description: Testet Stundling-Webabläufe mit dem bestehenden Bun-Test-Setup und dokumentierten Browser-Werkzeugen.
---

# Webapp Testing – Stundling

## Projektvorgaben
- Primär `bun run test`, ergänzt durch `bun run lint`, `bun run typecheck` und `bun run build`.
- Tests benötigen eine lokale Test-Postgres-Instanz; Konfiguration in tests/helpers.ts lesen.
- Kein Playwright als Abhängigkeit hinzufügen, sofern das Projekt nicht bereits explizit darauf erweitert wurde.
- Keine Produktionsdaten oder Produktions-Credentials verwenden.

## Teststrategie
1. Vorhandene Tests und Fixtures lesen.
2. Nutzerablauf und relevante Server Actions/Route Handler bestimmen.
3. Positiv-, Negativ-, Rollen- und Mandantengrenzfälle abdecken.
4. DB-Tests gegen getrennte Testmandanten durchführen.
5. Bei UI-Änderungen die Browseransicht auf Handy, Tablet und Desktop prüfen, sofern Browserwerkzeuge bereitstehen.
6. Dark Mode, Tastatur, Fokus und Validierungsfeedback kontrollieren.
7. Logs auf unbeabsichtigte sensible Daten prüfen.
8. Test- und Serverprozesse bereinigen.

## Sicherheitsfälle
- Kein Lesen fremder Unternehmensdaten.
- Kein Schreiben/Ändern/Löschen fremder Firmendaten.
- RLS auch bei rohem SQL testen, wo relevant.
- Rollen- und Besitzerrechte testen.
- Session-/CSRF-/Einladungsabläufe bei entsprechenden Änderungen berücksichtigen.

## Bericht
Genau angeben, welche Befehle, Browseransichten und Randfälle ausgeführt wurden. Nicht ausgeführte Checks ausdrücklich benennen.
