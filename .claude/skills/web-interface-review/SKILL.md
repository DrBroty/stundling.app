---
name: web-interface-review
description: Prüft Stundling-Oberflächen auf Accessibility, responsive Qualität, Interaktionen, Formulare und Performance-Risiken.
---

# Web Interface Review

## Accessibility
- Semantische Elemente: Buttons für Aktionen, Links für Navigation.
- Bedienelemente mit zugänglichen Namen und sichtbaren Labels.
- Tastaturbedienbarkeit und sichtbarer Fokus.
- Kontrast, Screenreader-Ankündigungen und sinnvolle Überschriftenhierarchie.
- Status nicht ausschließlich über Farbe kommunizieren.

## Responsiveness und PWA
- Handy, Tablet und Desktop prüfen.
- Touch-Ziele ausreichend groß.
- Scrollbereiche, Tabellen, Dialoge und virtuelle Tastaturen berücksichtigen.
- Dark Mode und installierte PWA-Ansicht prüfen.

## Interaktionen
- Lade-, Leer-, Fehler-, Erfolgs- und Offlinezustände.
- Formvalidierung am passenden Feld mit hilfreichen Hinweisen.
- Doppelklicks, Retry und mehrfache Submits.
- Destruktive Aktionen schützen und Statusänderungen bestätigen.
- Navigation, Zurück-Verhalten und Session-Ablauf.

## Sicherheit
- Keine privaten Daten in URLs, Client-Logs oder ungeschützten Caches.
- UI darf Berechtigungsprüfungen im Server nicht ersetzen.
- Tenant-Scope muss bei jeder Datenanzeige und Mutation erhalten bleiben.

## Ergebnis
Findings nach Schwere sortieren, mit Datei/Zeile, Nutzerwirkung und kleinstmöglicher Behebung. Keine unbelegten Behauptungen.
