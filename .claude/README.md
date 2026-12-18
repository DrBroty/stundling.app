# Claude Code – Stundling

Projektbezogenes Agenten- und Skill-System für Stundling.

## Leitprinzip
Fast by default. Clean by design. No unnecessary complexity.

- Deutsch mit dem Nutzer; knapp, konkret und ohne Textwände.
- Bestehende Architektur und Konventionen bevorzugen.
- Vor Änderungen relevante Projektdateien und Next.js-Dokumentation lesen.
- Mandantentrennung ist eine Sicherheitsgrenze, kein Refactoring-Spielplatz.
- Keine unnötigen Agenten, Abhängigkeiten, Abstraktionen oder Frameworks ergänzen.

## Agenten
- `codebase-researcher` (Haiku): read-only Recherche und Mustererkennung.
- `ui-ux-architect` (Opus): UX-Konzept, Architektur und Priorisierung.
- `frontend-engineer` (Sonnet): abgegrenzte Implementierung.
- `performance-auditor` (Sonnet): messbasierte Performance-Analyse.
- `qa-reviewer` (Sonnet): unabhängige Qualitäts- und Sicherheitsprüfung.
- `deep-problem-solver` (Fable): Eskalation bei besonders schwierigen, langwierigen Problemen.

## Standardablauf
1. Haiku recherchiert nur die betroffenen Dateien und vorhandenen Muster.
2. Opus plant größere Änderungen und formuliert Akzeptanzkriterien.
3. Sonnet implementiert den vereinbarten Umfang.
4. QA prüft Diff, Tests, Accessibility, Mandantengrenzen und Regressionen.
5. Performance wird nur bei relevanten Oberflächen/Änderungen gemessen.

Kleine Bugfixes brauchen normalerweise keinen orchestrierten Multi-Agent-Workflow. Agent Teams nur bei mehreren unabhängigen Workstreams.

## Stundling-spezifische Leitplanken
- Next.js App Router, React, TypeScript, PostgreSQL, `pg`, SQL-Migrationen, Bun, Oxlint.
- Kein ORM einführen.
- Vor Next.js-Codeänderungen die installierte Next.js-Dokumentation unter `node_modules/next/dist/docs/` lesen; diese Next-Version hat abweichende APIs.
- Mandantendaten nur entsprechend `src/lib/db.ts` und `asUser(pool, userId, fn)` abfragen.
- Neue Tabellen mit Firmendaten brauchen RLS-Policies und Isolationstests.
- Keine Umgehung von RLS, keine privilegierten DB-Zugriffe aus App-Code und keine unsicheren SECURITY DEFINER-Funktionen.
- Authentifizierung, Passkeys, Einladungslinks, Rollen und Berechtigungen nicht beiläufig verändern.
- Bestehende SQL-Migrationskonventionen beibehalten.
- Bestehende UI-/PWA- und Dark-Mode-Konventionen respektieren.
- Tests mit `bun run test`; zusätzlich `bun run lint`, `bun run typecheck`, `bun run build`.
- Keine Produktionsdaten oder Secrets in Tests, Logs oder Agentenberichte aufnehmen.
