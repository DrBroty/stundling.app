# Product

<!-- impeccable:product-schema 1 -->

Quellen: README.md, docs/*.md, docs/releases/*, Code unter src/ (Stand 0.0.17.2) und das Redesign-Briefing vom Dezember 2026.
Punkte mit „(abgeleitet)“ stammen aus Code oder Briefing und sind nicht vom Betreiber bestätigt.

## Platform

web

Installierbare PWA (Handy, Tablet, Desktop), dazu eine eigene Tablet-Stempeluhr unter terminal.stundling.app.

## Users

- **Mitarbeitende** (Rolle „Mitarbeiter“) in kleinen und mittleren Betrieben: Kita, Hort, Pflege, Handwerk, Gastronomie, Bäckerei. Viele sind technisch unerfahren und stempeln am eigenen Handy, oft im Stehen, mit einer Hand, zu Schichtbeginn unter Zeitdruck, manchmal ohne Netz. Job: ein- und ausstempeln, Pause, eigene Stunden und Überstunden sehen, Urlaub beantragen, Schichten ansehen.
- **Leitung** (Rolle „Leitung“): plant Dienste, sieht Zeiten des Teams, gibt Monate frei, genehmigt Urlaub und Schichttausch. Arbeitet am Desktop oder Tablet im Büro und zwischendurch am Handy.
- **Inhaber** (Rolle „Inhaber“): legt die Firma an, lädt das Team ein, verwaltet Abo, Abrechnungsregeln, Standorte und Terminals. Entscheidet über den Kauf.
- **Besucher der Website** (abgeleitet): Inhaber und Leitungen kleiner Betriebe, die Papier-Stundenzettel oder Excel ablösen wollen, auch wegen der Pflicht zur Arbeitszeiterfassung.

## Product Purpose

Stundling ersetzt Stundenzettel: Arbeitszeit digital erfassen, mit Pausen, Soll und Ist, Überstundenkonto, Monatsfreigabe und Export für die Lohnabrechnung. Dazu Dienstplan, Urlaub und Abwesenheit, Kalender und eine Live-Ansicht „Heute“ für die Leitung. Erfolg: Mitarbeitende stempeln ohne Erklärung, die Leitung hat am Monatsende fertige, nachvollziehbare Zahlen.

## Positioning

- Stempeln funktioniert auch ohne Netz (Warteschlange im Gerät, Serverzeit-Korrektur, Kennzeichnung unsicherer Zeiten).
- Tablet-Stempeluhr mit QR-Code oder PIN, optional mit Standortprüfung ohne Speicherung der Koordinaten.
- Mandantentrennung doppelt abgesichert (App-Logik und PostgreSQL Row-Level-Security), sensible Felder verschlüsselt, Hosting in Deutschland (Hetzner).
- Änderungen an Zeiten nur mit Begründung, manipulationssicheres Änderungsprotokoll (Prüfkette).
- Open Source (AGPL-3.0), Quellcode öffentlich.
- Hinweise zum Arbeitszeitgesetz (Tageshöchstzeit, Pausen, Ruhezeit) als Werkzeug, keine Rechtsberatung.

## Operating Context

- Handy am Arbeitsplatz (Kita-Gruppenraum, Backstube, Baustelle, Pflegetour), oft helles Licht oder Frühschicht ab 6 Uhr, Handschuhe oder nasse Hände möglich (abgeleitet).
- Büro-Desktop für Dienstplan, Freigabe, Kosten und Export.
- Tablet an der Wand oder am Eingang als Stempeluhr.
- Monatsende-Ritual: Freigabe, Unterschrift (Mitarbeiter und Leitung), PDF-Monatsnachweis, CSV für die Lohnabrechnung.

## Capabilities and Constraints

Vorhanden (laut Code und Release-Notes):
- Registrierung als Firma, Login mit Passwort oder Passkey, Passwort zurücksetzen, Einladung per Link, Rollen Inhaber/Leitung/Mitarbeiter, mehrere Firmen pro Person.
- Stempeluhr mit Pause, Offline-Warteschlange, Nachtragen und Korrigieren mit Begründung, Storno, Protokoll.
- Monatsübersicht mit Soll, Ist, Differenz, Überstundenkonto, Arbeitszeitgesetz-Hinweisen, Zuschlagsstunden, Freigabe, digitaler Unterschrift, PDF- und CSV-Export.
- Team-Übersicht (Vollzeit/Teilzeit/Minijob), Personalkosten-Schätzung, Freigabe für alle, Mitarbeiter-Stammdaten.
- Dienstplan (Wochenraster, Vorlagen, Veröffentlichen, Schichttausch, Mindestbesetzung, Schichtmodelle, Bereiche).
- Urlaub und Abwesenheit (Antrag, Genehmigung, Krankmeldung, Resturlaub, Teamkalender), Kalender mit Einträgen und Feiertagen.
- Live-Ansicht „Heute“, Tablet-Terminals (QR, PIN, Standortprüfung), Push-Mitteilungen (wenn eingerichtet), Abo über Stripe (wenn eingerichtet): 30 Tage Test, 2 € pro Platz und Monat bis 49 Plätze, Staffelpreise darüber.
- Demo unter demo.stundling.app (Kita Sonnenkäfer, erfundene Daten).

Technische Grenzen für das Redesign: Next.js 16 App Router, React 19, TypeScript, Bun, PostgreSQL mit RLS, kein ORM, keine neuen Abhängigkeiten ohne Not, keine Migrationen, API-Verträge und Geschäftslogik unverändert, PWA- und Offline-Verhalten erhalten.

Sprache: Deutsch. Die App siezt („Sie“). Teile der alten Website duzten; das Redesign vereinheitlicht auf „Sie“ (abgeleitet aus dem B2B-Briefing).

## Brand Commitments

- Name „Stundling“, Wortmarke.
- Bildmarke `public/icon.svg`: drei abgerundete Balken (wie Zeilen eines Stundenzettels) und ein runder Haken. Grundfarbe Petrol `#0f766e`, Akzent Sonnengelb `#fcd34d` (Terminal-Icon). Bleibt erhalten, ebenso alle daraus erzeugten PWA-Icons und Startbilder.
- Schrift Nunito (selbst gehostet, OFL) für Überschriften; wird weiterentwickelt, nicht ersetzt (abgeleitet aus Briefing „Wiedererkennbarkeit nicht zerstören“).
- Ton: knapp, konkret, ohne Marketing-Floskeln, ehrlich zu Grenzen (z. B. „Hinweis-Werkzeug, keine Rechtsberatung“, „Die Position lässt sich fälschen“).

## Evidence on Hand

- Echte Produktoberfläche (diese Codebasis) und die Demo-Daten aus `src/lib/demo.ts` (Kita Sonnenkäfer, 7 erfundene Personen) als Material für Produktvorschauen.
- Tarif aus `src/lib/pricing.ts`.
- Keine Kundenstimmen, keine Kundenzahlen, keine Zertifizierungen, keine Auszeichnungen, keine Benchmarks. Nichts davon erfinden.
- Impressum und Datenschutz sind als Entwurf gekennzeichnet und müssen rechtlich geprüft werden; Texte nicht inhaltlich ändern.

## Product Principles

1. Stempeln zuerst: Die häufigste Handlung (ein, Pause, aus) ist überall mit einem Tipp erreichbar und funktioniert ohne Netz.
2. Ehrliche Zahlen: Jede Stunde ist nachvollziehbar (Quelle, Änderung, Begründung, Prüfkette), Unsicheres wird gekennzeichnet statt versteckt.
3. Für Menschen ohne Schulung: klare Sprache, große Ziele, keine Fachbegriffe ohne Erklärung.
4. Leitung sieht, was zu tun ist: offene Anträge, Freigaben und Auffälligkeiten stehen vorne, Kennzahlen dahinter.
5. Datenschutz als Haltung: Mandantentrennung, Verschlüsselung, Hosting in Deutschland, kein Tracking.

## Accessibility & Inclusion

WCAG 2.2 AA (Briefing). Touch-Ziele mindestens 44 px, auf der Stempeluhr deutlich größer. Tastaturbedienung vollständig. Hell- und Dunkelmodus, `prefers-reduced-motion` respektieren. Ältere und technisch unerfahrene Nutzer mitdenken.
