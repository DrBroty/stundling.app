# Claude Code – Agenten und Skills für Stundling

## Modellrouting

| Agent | Modell | Aufgabe |
|---|---|---|
| codebase-researcher | Haiku | Read-only Recherche, Muster und Fundstellen |
| ui-ux-architect | Opus | UX-Konzept, Architektur, Priorisierung |
| frontend-engineer | Sonnet | Umsetzung klarer Frontend-Aufgaben |
| performance-auditor | Sonnet | Messbasierte Performance-Prüfung |
| qa-reviewer | Sonnet | Unabhängige QA, Regression und Sicherheit |
| deep-problem-solver | Fable | Sehr schwierige, langwierige systemübergreifende Fehler |

Fable ist ein Eskalationsmodell, nicht der Standard für Programmierung.

## Skills
- `stundling-ui-ux`: Produkt- und Workflow-UX.
- `frontend-design`: eigenständige UI-Richtung.
- `web-interface-review`: Accessibility, Responsive, Interaktionen.
- `webapp-testing`: vorhandenes Bun-Testsetup und Browserprüfungen.
- `performance-review`: Messung und Optimierung.
- `database-review`: RLS und Mandantenisolation.

## Ablauf
1. Haiku erkundet den relevanten Teil des Repositories.
2. Opus plant größere Änderungen und erstellt Akzeptanzkriterien.
3. Sonnet implementiert abgegrenzte Aufgaben.
4. QA prüft Code, Tests, Tenant-Isolation und UX unabhängig.
5. Performance-Audit nur bei relevanter Nutzerwirkung.

## Stundling-spezifisch
- Next.js 16 App Router, React, TypeScript, PostgreSQL via pg, SQL-Migrationen.
- Bun, Oxlint und Bun-Test-Runner.
- Kein ORM.
- Installierte Next.js-Dokumentation lesen; Version ist nicht mit älteren Mustern gleichzusetzen.
- Mandantendaten nur über `asUser(pool, userId, fn)` und RLS.
- Neue Firmendatentabellen erhalten RLS-Policies und Isolationstest.
- Responsive für PWA-Handy, Tablet und Desktop.
- Dark Mode, Passkeys, Auth und Rollen unverändert respektieren.

## Prinzip
Fast by default. Clean by design. No unnecessary complexity.
