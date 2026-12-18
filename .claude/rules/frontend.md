---
description: Regeln für Next.js-Frontend, PWA und UX.
---

# Frontend

- Folge AGENTS.md und der installierten Next.js-Dokumentation unter node_modules/next/dist/docs/.
- Server Components sind Standard; Client Components nur bei erforderlichem Browser-State/Events.
- Nutze bestehende UI-Komponenten und CSS-Konventionen.
- Responsive für Handy, Tablet und Desktop; Handy ist ein zentrales Nutzungsszenario.
- Dark Mode, PWA-Installierbarkeit, Tastaturbedienung, Fokus und Screenreader berücksichtigen.
- Formulare benötigen klare Labels, Validierung, Lade- und Fehlerzustände.
- Keine neuen Frameworks, CSS-Systeme oder Komponentenbibliotheken als Nebenwirkung.
- Keine sensiblen Mandanten- oder Kontodaten in Client-Bundles oder Browser-Logs.
- Neue externe Requests und Fonts hinsichtlich Datenschutz und Ladezeit bewerten.
