---
name: Stundling
description: Arbeitszeit erfassen, ohne Zettel. Der Stundenzettel als Designsystem: Papier, Tinte, Zeitband.
colors:
  paper: "#efece2"
  sheet: "#f9f7f0"
  sheet-2: "#f3f0e6"
  sheet-3: "#e5e1d3"
  ink: "#15140f"
  ink-2: "#55524a"
  ink-3: "#77746a"
  line: "#d3cebd"
  rule: "#15140f"
  line-input: "#767262"
  petrol: "#0f766e"
  petrol-strong: "#0b5c56"
  petrol-tint: "#dce9e2"
  sun: "#fcd34d"
  sun-strong: "#e0a800"
  sun-tint: "#fff7d9"
  on-sun: "#3b2f00"
  ok: "#177245"
  warn: "#8a5300"
  danger: "#b42318"
  dark-paper: "#12110e"
  dark-sheet: "#1a1915"
  dark-ink: "#efece2"
  dark-petrol: "#3dc2ae"
typography:
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "8.5rem"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.065em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "2.625rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.045em"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
rounded:
  none: "0"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
components:
  button-primary:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.none}"
    height: "44px"
  button-stamp:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    height: "52px"
  topbar:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    height: "56px"
---

# Stundling Designsystem

Quelle der Wahrheit für Werte: `src/app/globals.css` (Tokens als CSS-Variablen, hell und dunkel). Stand: Redesign vom 22.12.2026 (0.0.18.0). Es ersetzt die „Dienstplantafel“ (Nunito, Petrol-Seitenleiste, Karten mit Rundung).

## Leitbild: Zettel und Zeitband

Stundling ersetzt den Stundenzettel. Also sieht es aus wie einer, nur besser: warmes Papier, schwarze Tinte, harte Linien, Zahlen in Tabellenziffern. Zeit ist immer eine Achse: ein Balken auf einer Skala von 5 bis 21 Uhr („Zeitband“). Petrol ist die Arbeitszeit. Gelb gibt es nur für „jetzt“ und „läuft“.

Ton: sachlich, direkt, eckig. Keine Verläufe, kein Glühen, keine Rundungen, keine Pillen, keine Deko. Jede Fläche hat einen Zweck.

## Colors

- **Papier:** `paper` (Seitengrund, warm), `sheet` (Blätter, Felder), `sheet-2`/`sheet-3` (Füllung, Spur).
- **Tinte:** `ink` für Text, Hauptknopf und Strukturlinien (`rule`). `ink-2` für Nebentext (mind. 6:1 auf Papier), `ink-3` nur für Icons.
- **Linien:** `rule` (1 bis 2 px, Tinte) trägt die Struktur: Kopfleiste, Karten, Zeitband, Tabellenkopf. `line` (hell) trennt Zeilen. `line-input` für Felder und Knöpfe (3:1).
- **Petrol:** Arbeitszeit, Links, Haupt-Aktionen. **Sonnengelb:** nur eingestempelt, heute, Jetzt-Linie, Zähler offener Aufgaben. Text darauf immer `on-sun`.
- **Status:** `ok`, `warn`, `danger` mit `-tint`. Rot nur für Fehler, Verstöße, Zerstörendes.
- **Dunkel:** warmes Schwarz statt Grün. Linien und Text werden hell, Petrol wird `dark-petrol`.

## Typography

- **Inter** (selbst gehostet, OFL, `public/fonts`) für alles. Überschriften 800, enge Laufweite (-0.045em), Ziffern immer `tabular-nums`.
- Die Uhr ist das Hauptelement der Übersicht: bis 8,5 rem, Gewicht 800, Laufweite -0.065em.
- Seitentitel groß (bis 2,6 rem), Text 16 px, Nebentext 13 bis 15 px. Keine Versal-Labels.

## Layout

- 4-px-Raster. App-Inhalt bis 90 rem.
- **Kopfleiste statt Seitenleiste** (ab 768 px): Wortmarke, Navigation nur als Text, aktiv = 3 px Petrol-Unterstrich, rechts Firma, Konto, Abmelden. Unter 768 px: schmale Kopfzeile oben, Leiste unten mit Stempeln als quadratischem Hauptknopf in der Mitte.
- Übersicht: Uhr und Stempel-Knopf oben (keine Karte, nur eine Linie darunter), darunter das Zeitband der Woche, daneben Listen für Leitung, Schichten, Buchungen.
- Safe Areas des iPhones überall berücksichtigt.

## Shapes und Tiefe

- **Keine Rundungen.** Alle `--r-*` sind 0. Ausnahme: Statuspunkte (Kreis) und die Telefon-Attrappe auf der Startseite. Das Logo bleibt, wie es ist.
- Keine Schatten. Schwebendes (Dialog, Menü, Toast) bekommt einen 2-px-Rahmen in `rule`.
- Strukturlinie `rule` für Karten (1 px), Kopfleiste und Zeitband-Achse (2 px).

## Components

- **Stempeluhr** (`.clock-card`): Firma und Status (rechteckig mit Rand), riesige Ziffern, Knopf in Tinte (`primary` in der Uhr ist schwarz, Hover Petrol). Läuft sie, wird die Linie darunter gelb.
- **Zeitband** (`Zeitband.tsx`, `.zb`): je Tag eine Zeile, Balken auf der Achse 5 bis 21 Uhr, laufende Zeit gelb, Jetzt-Linie, heutige Zeile gelb getönt, Summe rechts. Zahlen stehen immer daneben, der Balken ist nur Bild.
- **Knöpfe:** `primary` (Petrol, einer pro Bereich), Standard (Rand), `ghost`, `danger`. 44 px hoch. Riskantes über `HoldButton`.
- **Tabellen:** Kopf mit 2-px-Tintenlinie, Zeilen mit Haarlinie, Zahlen rechts, `tabular-nums`.
- **Formulare:** Beschriftung über dem Feld, Fehler mit Punkt, Speichern-Zustand inline.
- **Listen, Segmente, Dialog, Leerzustände:** wie bisher, nur eckig.

## Do's and Don'ts

- Do: Zeit als Balken auf einer Achse oder als Tabellenziffern zeigen. Live in Gelb.
- Do: Linien statt Flächen und Schatten. Eine Hauptaktion pro Bereich.
- Do: Leerzustände sagen, was passiert. Fehler sagen, was zu tun ist.
- Don't: Rundungen, Pillen, Verläufe, Glas, Schatten, Randbalken an Karten, Karten in Karten.
- Don't: Gelb für Deko oder Text auf hellem Grund. Blau oder Orange als Hauptfarbe.
- Don't: erfundene Kundenzahlen, Bewertungen oder Zertifikate auf der Website.
