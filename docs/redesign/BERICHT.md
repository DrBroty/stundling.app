# Redesign Stundling: Bericht

Stand: 18. Dezember 2026 · Branch `claude/vigilant-bohr-izuio8` · Basis: `DrBroty/stundling.app` @ `7254cd7` (als unveränderter Import in Commit `e8f4b38`)

## Kurzfassung

- Stundling hat ein eigenständiges Designsystem bekommen. Leitbild ist die **Dienstplantafel**: Zeitspannen sind abgerundete Streifen wie im Logo, Petrol ist der Rahmen, Sonnengelb markiert nur „jetzt“ und „läuft“. Marke (Logo, Petrol, Gelb, Nunito) bleibt wiedererkennbar.
- Alle öffentlichen Seiten und alle App-Ansichten sind überarbeitet. Die Stempeluhr ist jetzt auch auf der Übersicht, Ein- und Ausstempeln geht also mit einem Tipp direkt nach dem Öffnen.
- Keine Änderung an Geschäftslogik, Datenbank, RLS, Auth, Passkeys, API oder Offline-Logik. Keine neuen Abhängigkeiten. Alle 333 Tests, Lint, Typecheck, Build und der PWA-End-to-End-Test laufen grün.
- **Nicht gepusht und nicht deployt** (wie im Briefing verlangt). Alle Commits liegen lokal auf dem Branch.

## Vorgehen und Skills

| Skill | Einsatz |
|---|---|
| Impeccable (pbakaus/impeccable) | `PRODUCT.md` (Produktwahrheit), Herleitung der Richtung, Craft-Floor-Regeln, Detektor `impeccable detect` über alle 53 geänderten UI-Dateien: **0 Befunde** (ein Fund, ein seitlicher Akzentstreifen, wurde behoben) |
| Emil Kowalski (emil-design-eng, animate, review-animations) | Bewegungsregeln: nur als Antwort auf Handlungen, 120–280 ms, `--ease-out`, Druck-Feedback `scale(.97)`, Dialog/Blatt/Toast, keine Layout-Animationen, `prefers-reduced-motion` |
| Frontend Design (anthropics/skills) | Typografie, Vermeidung generischer KI-Muster (Versal-Kicker, Kartengitter, Verläufe), Texte aus Nutzersicht |
| Web Design Guidelines, React Best Practices (vercel-labs) | Unabhängiger Review durch einen separaten Agenten (siehe „Qualitätssicherung“) |
| SEO Audit (coreyhaines31/marketingskills) | robots, Sitemap, Canonicals, Open Graph, strukturierte Daten, Indexierungsschutz |

Hinweis: Der Würfelschritt `impeccable concept-seed` verlangt vorab eine Zustimmung zur Telemetrie. Die habe ich nicht in deinem Namen erteilt. Die Richtung ist stattdessen nach dem Impeccable-Verfahren (Welt aus dem Alltag der Zielgruppe, sieben Kandidaten, Abgleich mit dem Briefing) hergeleitet und durch das Briefing weitgehend festgelegt („bestehende Branding-Elemente weiterentwickeln“, europäisches B2B, zurückhaltende Akzente). `PRODUCT.md` ist aus Code, README, Release-Notes und Briefing abgeleitet; abgeleitete Punkte sind markiert.

## Analyse (Ausgangslage)

- Next.js 16 App Router, React 19, TypeScript, Bun, PostgreSQL mit RLS, ein globales Stylesheet mit gemeinsamen Klassen.
- Rollen: Inhaber, Leitung, Mitarbeiter. Bereiche: Website (stundling.app), App (mein.), Tablet-Stempeluhr (terminal.), Demo (demo.).
- Die App ist weiter als die alte Website zeigte: Dienstplan, Urlaub, Kalender, „Heute“, Terminal, Kosten, Abo und Push sind laut Release-Notes 0.0.10 bis 0.0.17 live. Die alte Startseite führte Dienstplan und Urlaub noch als „bald“.

## Änderungen

### Designsystem (`src/app/globals.css`, `DESIGN.md`)
- Tokens für Hell und Dunkel (Flächen, Schrift, Linien, Marke, Status), 4-px-Raster, Radien, Schatten nur für Schwebendes, Bewegungskurven. Alte Variablennamen bleiben als Alias, damit nichts bricht.
- Kontraste geprüft: Text mindestens 4,5:1 (Nebentext 6,4:1), Feld- und Knopfränder 3:1 (WCAG 1.4.11).
- Bausteine: Seitenkopf, Segment-Reiter, Werkzeugleiste mit `MonthNav`, Blätter, Listen, Kennzahlenzeile statt Kachelgitter, Tabellen mit heutiger Zeile, Aufklappbereich, Leer- und Statuszustände, Dialog (am Handy als Blatt von unten), Toast.
- `DESIGN.md` dokumentiert Tokens (maschinenlesbar) und Regeln. Künftige Funktionen (z. B. Erweiterungen von Dienstplan und Urlaub) setzen sich aus diesen Bausteinen zusammen.

### Website
- Neue Startseite: klare Aussage (was, für wen, welcher Aufwand entfällt, wie einfach), Produktvorschau aus echten App-Bausteinen (Live-Ansicht „Heute“ mit Jetzt-Linie und Handy-Stempeluhr, Demo-Daten der Kita Sonnenkäfer, als Beispiel gekennzeichnet), Arbeitstag in drei Schritten, Funktionen, Rollen, Datenschutz-Fakten, Preise direkt aus `src/lib/pricing.ts`, Abschluss mit Demo-CTA.
- Keine erfundenen Kunden, Zahlen, Bewertungen oder Zertifikate. Alle Aussagen stammen aus Code, Doku oder Datenschutzerklärung.
- Kopfzeile mit Menü am Handy (schließt bei Linkwahl, Esc, Tippen daneben), neue Fußzeile.
- Anmeldung, Registrierung, Passwort vergessen/zurücksetzen, Einladung, Abgemeldet, Support, Impressum, Datenschutz, Demo-Einstieg und eine neue 404-Seite. Rechtstexte inhaltlich unverändert.
- Ansprache einheitlich „Sie“ (die alte Startseite duzte, die App siezt).

### App
- Neue Hülle: Handy mit Kopfzeile und Leiste unten (Stempeln als runder Hauptknopf, gelber Punkt, wenn die Zeit läuft), Tablet mit schmaler Leiste, Desktop mit Seitenleiste in Petrol mit Firma und Konto.
- **Stempeluhr:** Statuschip, große Uhr, 64 px hohe Knöpfe, Tagesstreifen (Arbeit/Pause), verständliche Zeile für übertragen, offline und wartend. Logik unverändert.
- **Übersicht:** Stempeluhr direkt oben, Wochenstreifen, Kennzahlen (Heute, Woche, Überstundenkonto), nächste Schichten, letzte Buchungen; für die Leitung „Urlaubsanträge, Heute im Betrieb, Monatsfreigabe“.
- **Stempeln:** „Zeit nachtragen“ als Aufklappbereich (Leitung: offen).
- **Monatsübersicht:** Monatswechsel, Personenfilter, Export oben; Soll/Ist/Differenz/Konto; heutige Zeile markiert; Downloads als Liste; Soll-Einstellungen im Aufklappbereich.
- **Team, Kosten, Freigabe, Protokoll, Mitarbeiter, Urlaub, Teamkalender, Kalender, Dienstplan, Heute, Einstellungen, Konto, Firma, Terminals, Abo, Tablet-Stempeluhr:** im neuen System, Schichten und Kalendereinträge als Streifen mit Farbpunkt statt Randbalken, beschreibende Überschriften, einheitliche Zurück-Links.
- **Offline-Seite** im neuen Stil, Service-Worker-Version erhöht, damit sie ausgeliefert wird.

### SEO
- `robots.ts` je Adresse: Website crawlbar ohne angemeldete Bereiche; App, Terminal und Demo komplett gesperrt.
- `sitemap.ts` mit den öffentlichen Seiten, Canonicals, Meta-Beschreibungen, Open Graph mit eigenem Vorschaubild (`public/og.png`, erzeugt mit `scripts/og-image.cjs`), JSON-LD `SoftwareApplication`.
- Nicht indexierbar: `/app/*` (Meta `noindex` und `X-Robots-Tag`), `/api/*`, die App-Adresse, Abo, Stempel-Link, Terminal, Einladung, Reset, Abgemeldet.

## Gefundene und behobene Fehler

| Fehler | Status |
|---|---|
| Teamkalender läuft am Handy 197 px seitlich über (Screenreader-Texte entkamen dem Scroll-Container) | behoben, bestand schon vorher |
| Doppelte React-Keys in den Einstellungen | behoben, bestand schon vorher |
| Terminal-Kopplung und „nicht eingerichtet“ ohne Seitenrand | behoben, bestand schon vorher |
| Verschachtelte `<main>` (Abo, Stempel-Link, Terminal) | behoben, bestand schon vorher |
| Sehr langer Personenname verbreitert die Monatsübersicht | behoben (im Test gefunden) |
| Website-Kopfzeile auf 320/360 px zu breit, „Ausstempeln“ passt nicht in halbe Breite | behoben (im Review gefunden, Regression des Redesigns) |

## Qualitätssicherung

| Prüfung | Ergebnis |
|---|---|
| `bun run test` (inkl. Mandantentrennung) | 333 bestanden, 0 fehlgeschlagen |
| `bun run lint` (oxlint, deny-warnings) | sauber |
| `bun run typecheck` | sauber |
| `bun run build` (standalone) | erfolgreich; 3 Turbopack-Warnungen zu `src/lib/migrate.ts` bestanden schon vorher |
| `node e2e/pwa.cjs` gegen Production-Build | „Alles OK“: Installierbarkeit, Service Worker, Offline-Stempeln, Warteschlange, Offline-Seite, Update- und Install-Hinweis, 320/390/768/1280 px hell und dunkel ohne seitliches Scrollen |
| Screenshot-Matrix `e2e/screens.cjs` (Production-Build) | 300 Aufnahmen, 0 Auffälligkeiten (kein Überlauf, keine Konsolenfehler) |
| Schmale Geräte 320/360/390 px | Kopfzeile, Menü und Stempelknöpfe passen |
| Impeccable-Detektor | 0 Befunde |
| Unabhängiger Code-Review (separater Agent: Web Design Guidelines, Emil, React Best Practices, WCAG 2.2) | 1 kritischer, 10 wichtige Punkte; alle kritischen und wichtigen behoben, ebenso die meisten kleinen |

Abgedeckte Fälle: alle Rollen (Inhaberin, Mitarbeiterin), neue Firma mit sehr langem Namen und ohne Daten (Leerzustände), Betrieb mit 29 Personen (große Tabellen), Detailseiten, Fehlerseiten, Hell- und Dunkelmodus, Offline.

Lokale Testdaten: Demo-Daten aus `src/lib/demo.ts` plus zwei Testfirmen, nur in einer lokalen Datenbank im Container. Keine Produktionsdaten.

## Vorher/Nachher

- Vergleichsbilder: [`docs/redesign/vergleich/`](vergleich/) (Startseite, Anmeldung, Übersicht, Stempeln hell/dunkel, Monat, Team, Dienstplan, Einstellungen, Teamkalender)
- Vorher: [`screenshots/vorher/`](screenshots/vorher/) mit 390 und 1440 px hell und dunkel, 768 und 1920 px hell (aus dem unveränderten Ausgangsstand)
- Nachher: [`screenshots/nachher/`](screenshots/nachher/) mit 390, 768, 1440 und 1920 px hell; 390 und 1440 px dunkel; Leerzustände, große Tabellen, Detailseiten
- Dateinamen: `<gruppe>/<seite>-<breite>-<theme>.jpg`; Gruppen `public`, `owner` (Inhaberin), `employee` (Mitarbeiterin), `empty` (leere Firma, langer Name), `big` (29 Personen), `detail`
- Neu erzeugen: `OUT=docs/redesign/screenshots/nachher VIEWPORTS=390,768,1440,1920 THEMES=light,dark node e2e/screens.cjs`

## Leistung

Gemessen mit `e2e/perf.cjs` (Playwright, Chrome DevTools), Handy 390 px, CPU 4x gedrosselt, Netz 9 Mbit/s bei 170 ms Latenz, Production-Build, Median aus 3 Läufen.

| Seite | LCP vorher | LCP nachher | CLS nachher | Load vorher | Load nachher | JS vorher → nachher | CSS vorher → nachher |
|---|---|---|---|---|---|---|---|
| Startseite | 476 ms | 524 ms | 0,000 | 721 ms | 731 ms | 147,0 → 142,1 kB | 8,4 → 13,7 kB |
| Anmeldung | 440 ms | 468 ms | 0,000 | 750 ms | 717 ms | 152,1 → 148,9 kB | 8,4 → 13,7 kB |
| Übersicht | 456 ms | 476 ms | 0,001 | 715 ms | 671 ms | 150,2 → 149,0 kB | 8,4 → 12,7 kB |
| Stempeln | 476 ms | 456 ms | 0,000 | 817 ms | 694 ms | 153,9 → 150,1 kB | 9,7 → 13,8 kB |
| Monat | 468 ms | 484 ms | 0,000 | 850 ms | 707 ms | 152,9 → 148,7 kB | 9,7 → 13,8 kB |

Alle Werte liegen weit im grünen Bereich (LCP gut < 2500 ms, CLS gut < 0,1). Etwas weniger JavaScript, schnellere Ladezeit in der App. Das CSS ist größer (ein vollständiges System statt nachgewachsener Einzelregeln), die Startseite enthält mehr Inhalt. Ein Font-Preload wurde getestet und wieder entfernt, weil er den LCP messbar verschlechterte.

## Offene Punkte und Entscheidungen für dich

1. **Inhalte auf der Startseite bestätigen:** Preise (aus `pricing.ts`; ist die Bezahlung in Produktion aktiv?), Dienstplan und Urlaub jetzt als verfügbar statt „bald“, Aussagen zu Hetzner und AVV (aus der Datenschutzerklärung).
2. **Ansprache:** Website jetzt durchgehend „Sie“.
3. **Rechtstexte:** Impressum und Datenschutz sind weiterhin als Entwurf markiert und müssen juristisch geprüft werden (Inhalt nicht verändert).
4. **Barrierefreiheit, nicht verändert:** In der Handy-Leiste weicht die Tab-Reihenfolge von der sichtbaren Reihenfolge ab (Stempeln steht sichtbar in der Mitte). Das bestand schon vorher. Eine Lösung bräuchte eine andere Reihenfolge am Desktop.
5. **Kleinere Aufräumarbeiten:** einige Inline-Styles in Seiten, doppelte Abfragen (laufende Zeit im Layout und auf der Seite, `currentUser` ohne `cache()`), `theme-color` weicht leicht vom Seitengrund ab.
6. **Nicht automatisch prüfbar:** echte Installation auf iPhone und iPad (Safe Areas, Startbilder), PIN-Tastatur und Standortprüfung der Tablet-Stempeluhr in allen Zuständen.
7. **CI:** Der Workflow `.github/workflows/ci.yml` holt den Code mit SHA-256-Objektformat. In diesem SHA-1-Repo würde er bei einem Pull Request scheitern (unverändert übernommen).
8. **Repo-Größe:** Vorher- und Nachher-Aufnahmen belegen zusammen etwa 57 MB.
9. **Push:** Der Branch ist nur lokal committet. Er wird erst nach deiner Freigabe gepusht.

## Neue und geänderte Dateien (Auswahl)

- Neu: `PRODUCT.md`, `DESIGN.md`, `src/app/(site)/layout.tsx`, `src/app/not-found.tsx`, `src/app/robots.ts`, `src/app/sitemap.ts`, `src/components/{Brand,ThemeButton,SiteMenu,MonthNav}.tsx`, `public/og.png`, `scripts/og-image.cjs`, `e2e/screens.cjs`, `e2e/perf.cjs`
- Neu geschrieben: `src/app/globals.css`, `src/app/plan.css`, `src/app/absence.css`, `src/app/terminal/terminal.css`, `src/app/(site)/page.tsx`, `src/app/app/page.tsx`, `src/app/app/layout.tsx`, `src/components/AppNav.tsx`, `public/offline.html`
- Öffentliche Seiten nach `src/app/(site)/` verschoben (Route Group, URLs unverändert)
