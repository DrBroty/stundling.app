---
description: Regeln für Datenbankzugriffe, SQL-Migrationen und Mandantentrennung.
---

# Datenbank und Mandantentrennung

- Lies README.md und src/lib/db.ts vor Änderungen an DB-Zugriffen.
- Firmendaten nur im korrekten Benutzerkontext über `asUser(pool, userId, fn)`.
- Neue Tabellen mit Firmendaten benötigen RLS-Policies und einen Isolationstest.
- RLS nicht deaktivieren, umgehen oder durch privilegierte App-Rollen aushebeln.
- Keine Mandanten-ID aus untrusted Client-Eingaben ungeprüft übernehmen.
- SECURITY DEFINER-Funktionen minimal halten und Suchpfad, Rechte und Eingaben prüfen.
- Transaktionen und SET LOCAL Kontext nicht durch separate Verbindungen aufbrechen.
- Kein ORM einführen; bestehende pg-/SQL-Muster nutzen.
- Migrationen ergänzen passende Tests und bleiben rückwärtsbewusst.
- Discord-/CloudMod-Mandantenmuster nicht ungeprüft übernehmen; maßgeblich ist Stundlings DB-Implementierung.
