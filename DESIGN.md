---
name: Stundling
description: Arbeitszeit erfassen, ohne Zettel. Die Dienstplantafel als Designsystem.
colors:
  paper: "#f2f5f4"
  sheet: "#ffffff"
  sheet-2: "#f7f9f8"
  sheet-3: "#edf1f0"
  ink: "#10201e"
  ink-2: "#4a5c58"
  ink-3: "#6b7c78"
  line: "#dfe6e4"
  line-strong: "#c9d3d0"
  line-input: "#82958f"
  petrol: "#0f766e"
  petrol-strong: "#0b5c56"
  petrol-deep: "#0b3a36"
  petrol-tint: "#e4f1ef"
  sun: "#fcd34d"
  sun-strong: "#e0a800"
  sun-tint: "#fff7d9"
  on-sun: "#3b2f00"
  ok: "#177245"
  warn: "#8a5300"
  danger: "#b42318"
  dark-paper: "#0d1514"
  dark-sheet: "#141e1d"
  dark-ink: "#e7efed"
  dark-ink-2: "#a2b5b0"
  dark-petrol: "#3dc2ae"
  dark-on-petrol: "#04211f"
typography:
  display:
    fontFamily: "Nunito, ui-rounded, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 850
    lineHeight: 1.06
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Nunito, ui-rounded, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Nunito, ui-rounded, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 800
    lineHeight: 1.2
  clock:
    fontFamily: "Nunito, ui-rounded, system-ui, sans-serif"
    fontSize: "4.75rem"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 650
    lineHeight: 1.2
  caption:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  xs: "3px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  pill: "4px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "72px"
components:
  button-primary:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.sm}"
    height: "44px"
    padding: "9px 17px"
  button-primary-hover:
    backgroundColor: "{colors.petrol-strong}"
  button-secondary:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "44px"
  button-stamp:
    backgroundColor: "{colors.petrol}"
    textColor: "{colors.sheet}"
    rounded: "{rounded.md}"
    height: "64px"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "44px"
  sheet:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.md}"
    padding: "24px"
  strip-live:
    backgroundColor: "{colors.sun}"
    textColor: "{colors.on-sun}"
    rounded: "{rounded.pill}"
  strip-plan:
    backgroundColor: "{colors.petrol-tint}"
    textColor: "{colors.petrol}"
    rounded: "{rounded.pill}"
  sidebar:
    backgroundColor: "{colors.petrol-deep}"
    textColor: "{colors.sheet}"
    width: "256px"
---

# Stundling Designsystem

Quelle der Wahrheit für Werte: `src/app/globals.css` (Tokens als CSS-Variablen, hell und dunkel). Seitenbausteine für Dienstplan, Kalender, Team und Heute: `src/app/plan.css`, Urlaub: `src/app/absence.css`, Tablet-Stempeluhr: `src/app/terminal/terminal.css`.

## Overview

**Leitbild: die Dienstplantafel im Personalraum.** Jede Zeitspanne ist ein kantiger Streifen (kleiner Radius) auf einer Zeitachse, wie die drei Balken der Bildmarke. Petrol ist der Rahmen (Seitenleiste, Hauptaktion), Sonnengelb ist reserviert für „jetzt“ und „läuft“ (eingestempelt, heute, Jetzt-Linie). Alles andere bleibt ruhig: helles, leicht petrolgetöntes Papier, weiße Blätter, Haarlinien.

Ton: freundlich, sachlich, europäisch. Keine Verläufe, kein Glühen, keine Deko-Badges, keine Kartengitter als Seitengerüst. Die Oberfläche soll für Menschen ohne Schulung funktionieren: große Ziele, klare Zustände, eine Hauptaktion pro Bereich.

Modus je Fläche: Website = überzeugen (die Tafel als Beweis im ersten Bildschirm), App = arbeiten (Navigation und Bedienelemente sind Standard, die Welt liefert nur Farbe, Schrift, Dichte und die Streifen).

## Colors

- **Grund und Flächen:** `paper` (Seitengrund), `sheet` (Blätter, Felder), `sheet-2` (Tabellenkopf, Hover), `sheet-3` (Spur von Segmenten und Balken).
- **Schrift:** `ink` für Text, `ink-2` für Nebentext (mind. 6:1 auf Papier), `ink-3` nur für Icons und große Ziffern.
- **Linien:** `line` für Trenner, `line-input` für Felder und Knöpfe (3:1 nach WCAG 1.4.11).
- **Marke:** `petrol` (Aktion, Links, Arbeitszeit), `petrol-deep` (Seitenleiste, Abschlussband), `petrol-tint` (aktive Navigation, Icon-Flächen, geplante Schicht).
- **Signal:** `sun` nur für Live-Zustände: eingestempelt, heute, Jetzt-Linie, Zähler für offene Aufgaben. Text darauf immer `on-sun`.
- **Status:** `ok`, `warn`, `danger` jeweils mit `-tint` als Fläche. Rot nur für Fehler, Verstöße und destruktive Aktionen.
- **Farbtöne für Bereiche und Kalender** (`.t0` bis `.t4` in plan.css): Hellgrau, Petrol, Gelb, Rot, Grau. Immer als Fläche plus Punkt, nie als Randbalken.
- **Dunkelmodus:** eigene Werte für alle Rollen (siehe `html[data-theme="dark"]` in globals.css). Petrol wird heller (`dark-petrol`), Text auf Petrol wird dunkel (`dark-on-petrol`). Standard ist „System“, wählbar unter Einstellungen, Darstellung.

## Typography

- **Nunito** (selbst gehostet, OFL, `public/fonts`) für Überschriften, Wortmarke, Kennzahlen und die Uhr. Gewichte 750 bis 850, leicht negative Laufweite. Ziffern immer `tabular-nums`.
- **Systemschrift** für Fließtext, Formulare, Tabellen und Navigation: schnell, vertraut, auf jedem Gerät gut lesbar.
- Skala: 12 / 13 / 15 / 16 / 18 / 20 / 30 px in der App, Startseite bis 56 px. Überschriften bleiben bewusst klein; Hierarchie entsteht über Gewicht und Abstand.
- Zeilenlänge für Text höchstens etwa 68 Zeichen (`.prose`, `.lead`).
- Keine Versal-Labels, keine Kicker über Überschriften.

## Layout

- 4-px-Raster (`--s-1` bis `--s-8`). Mehr Abstand über einer Überschrift als darunter.
- **App-Hülle:** Handy (< 768 px) mit Kopfzeile und Leiste unten (Stempeln als quadratischer Hauptknopf in der Mitte, Rest unter „Mehr“). Tablet (768 bis 1199 px) mit schmaler Leiste links (Icon über Beschriftung). Desktop (ab 1200 px) mit 256 px breiter Seitenleiste in `petrol-deep` mit Firma und Konto.
- **Website:** Inhalt maximal 75rem breit, Abschnitte als Bänder (`.band`, `.band-alt`), abschließendes Band in `petrol-deep`.
- Seitenkopf in der App: `.page-head` (Datum oder Kontext klein darüber, Titel), darunter Unterreiter als Segment (`.seg-tabs`), dann `.toolbar` (Monatswechsel, Filter, Export rechts).
- Safe Areas des iPhones werden überall berücksichtigt (`env(safe-area-inset-*)`).

## Elevation & Depth

Weitgehend flach. Blätter haben eine Haarlinie und höchstens `--shadow-1` (1 px). Nur Schwebendes bekommt `--shadow-2`: Dialog, Toast, Update-Leiste, Menü, Hauptknopf in der Handy-Leiste. Im Dunkelmodus entfallen kleine Schatten ganz. Keine farbigen Lichthöfe.

## Shapes

- `pill` (nur 4 px, bewusst keine Rundung) für alles, was Zeit darstellt: Streifen, Balken, Fortschritt, Chips. Keine Pillen, keine Kreise für Flächen (Nutzerregel).
- `sm` (10 px) für Knöpfe und Felder, `md` (14 px) für Blätter und Listen, `lg` (20 px) für Dialoge, Stempeluhr und Anmeldekarte.
- Avatare quadratisch mit kleinem Radius. Icons: ein Satz Linien-Icons (24er Raster, 1,8 px, runde Enden) in `src/components/Icon.tsx`.

## Components

- **Stempeluhr** (`Stempeluhr.tsx`, `.clock-card`): Statuschip (nicht eingestempelt, eingestempelt in `sun`, Pause in `petrol-tint`), große Uhr, Knöpfe 64 px hoch über die ganze Breite, Tagesstreifen (Arbeit petrol, Pause schraffiert, Jetzt gelb), Sync-Zeile (übertragen, offline, wartet). Kompaktvariante für die Übersicht.
- **Knöpfe:** `primary` (eine pro Bereich), Standard, `ghost`, `danger`, Größen `small` (36 px), normal (44 px), `big` (56 px). Druck-Rückmeldung `scale(.97)` in 120 ms. Riskante Aktionen über `HoldButton` (gedrückt halten).
- **Formulare:** Beschriftung über dem Feld, Hinweis darunter (`.hint`), Fehler mit Punkt-Symbol (`.error`), Speichern-Zustand inline (`.autostate`). Hauptknopf am Handy volle Breite.
- **Segment** (`.seg`, `.seg-tabs`): Unterreiter und Umschalter. **MonthNav**: ein Element „‹ Monat Jahr ›“.
- **Kennzahlen** (`.figures`, `.stats`, `.stat-cards`): eine Zeile mit Trennern statt einzelner Karten.
- **Listen:** `.settings-list` (Zeilen mit Icon, Titel, Untertitel, Chevron), `ul.list` (Haarlinien), `.entry-list` (Zeit links, Wert rechts).
- **Tabellen:** Kopf in `sheet-2`, Zahlen rechtsbündig mit `tabular-nums`, heutige Zeile in Gelbtönung, Scroll-Container immer mit `position: relative`.
- **Dialog** (`Dialog.tsx`): nativ, am Handy optional als Blatt von unten (`sheet`).
- **Aufklappbereich** (`.disclosure`): seltene Aufgaben wie „Zeit nachtragen“ oder Soll-Einstellungen.
- **Zustände:** `.empty` (Leerzustand mit Satz, was passiert), `.notice` (Hinweis), `.status-box` (ganze Seite: abgemeldet, ungültiger Link, 404).

## Do's and Don'ts

- Do: Neue Funktionen (z. B. Dienstplan-Erweiterungen, Urlaub) mit vorhandenen Bausteinen bauen: Seitenkopf, Segment, Werkzeugleiste, Blatt, Liste, Streifen.
- Do: Zeit immer als Streifen oder Ziffern mit `tabular-nums` zeigen. Live-Zustände in `sun`.
- Do: Leerzustände sagen, was als Nächstes passiert. Fehler sagen, was zu tun ist.
- Do: Bewegung nur als Antwort auf Handlungen (Dialog, Toast, Druck), 120 bis 280 ms, Ausklingen mit `--ease-out`; `prefers-reduced-motion` respektieren.
- Don't: Verläufe, Glas-Effekte als Deko, Glühen, Randbalken an Karten, Versal-Kicker, Karten in Karten, große Zahlenkacheln mit Akzentleiste.
- Don't: Gelb für Deko oder Text auf hellem Grund verwenden.
- Don't: erfundene Kundenzahlen, Bewertungen oder Zertifikate auf der Website.
