-- Sensible Felder verschlüsselt (AES-256-GCM, Schlüssel nur in der Umgebung, siehe src/lib/datacrypt.ts).
-- Nur hinzufügen: die Klartext-Spalten bleiben für die alte Version beim Blau/Grün-Wechsel.
-- Die neue Version schreibt nur noch hierhin und leert die Klartext-Spalten.
-- Bestandsdaten verschlüsselt scripts/migrate.ts (src/lib/pii.ts: encryptExisting) nach der Migration.
alter table users add column pii_enc text;
alter table absences add column med_enc text;
grant update (med_enc) on absences to stundling_app;
