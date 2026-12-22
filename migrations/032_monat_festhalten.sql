-- Freigabe hält Soll, Feiertage und Abwesenheiten des Monats fest: Spätere Änderungen (Wochenstunden, Standort, Feiertage) ändern ihn nicht mehr.
-- { weekly, days: [{day, soll, prep, label}], holidays: [[Tag, Name]] }. Für ältere Freigaben trägt scripts/migrate.ts den Stand nach.
alter table month_approvals add column basis jsonb;

-- Unterschrift: Fingerabdruck auch über das Soll je Tag. Leer = Unterschrift aus älterer Version, dann zählen nur die Einträge.
alter table month_signatures add column days_hash text check (length(days_hash) = 64);
drop index month_signatures_once;
create unique index month_signatures_once on month_signatures(company_id, user_id, month, signer_role, entries_hash, coalesce(days_hash, ''));

-- Lange Unterschriften: 4000 Punkte brauchen rund 120 kB
alter table month_signatures drop constraint month_signatures_strokes_check;
alter table month_signatures add constraint month_signatures_strokes_check
  check (jsonb_typeof(strokes) = 'array' and jsonb_array_length(strokes) between 1 and 30 and pg_column_size(strokes) <= 200000);
