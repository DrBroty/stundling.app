-- Kalender: Einträge der Firma (Reservierung, Veranstaltung, Termin, Intern, Sonstiges). Alle Mitglieder lesen, Leitung schreibt.
create table calendar_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  day date not null,
  start_time time,
  title text not null check (length(btrim(title)) between 1 and 80),
  category text not null default 'termin' check (category in ('reservierung', 'veranstaltung', 'termin', 'intern', 'sonstiges')),
  note text not null default '' check (length(note) <= 500),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index calendar_entries_company_idx on calendar_entries(company_id, day);

grant select, insert, update, delete on calendar_entries to stundling_app;
alter table calendar_entries enable row level security;
create policy calendar_entries_select on calendar_entries for select using (company_id in (select app_company_ids()));
create policy calendar_entries_insert on calendar_entries for insert with check (company_id in (select app_managed_company_ids()));
create policy calendar_entries_update on calendar_entries for update using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
create policy calendar_entries_delete on calendar_entries for delete using (company_id in (select app_managed_company_ids()));
