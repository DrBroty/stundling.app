---
name: database-review
description: Prüft Datenbankänderungen in Stundling auf Korrektheit, Sicherheit, RLS und Mandantenisolation.
---

# Database Review

Bei jeder DB-Änderung:
1. README.md und src/lib/db.ts lesen.
2. Migration und alle Aufrufpfade prüfen.
3. Prüfen, ob Abfragen über asUser(pool, userId, fn) laufen.
4. RLS-Policy und Datenbankrollen verifizieren.
5. Neue Isolationstests in tests/ ergänzen.
6. Positiv- und Negativfälle für mindestens zwei Mandanten ausführen.
7. SECURITY DEFINER-Funktionen auf minimale Privilegien, festen search_path und validierte Eingaben prüfen.
8. Transaktions- und Fehlerverhalten testen.

Blockierende Findings:
- Firmendaten ohne RLS.
- App-Queries ohne korrekten Benutzerkontext.
- Mandanten-ID vom Client ungeprüft vertraut.
- Tests decken fremden Lese-/Schreibzugriff nicht ab.
- Anwendung greift mit Eigentümer-/BypassRLS-Rechten auf Kundendaten zu.
