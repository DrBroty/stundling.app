-- Stundenkonto: Freizeitausgleich (Überstunden abbauen), Konto-Buchungen (Auszahlung, Korrektur) und Resturlaub-Verfall.
alter table absences drop constraint absences_type_check;
alter table absences add constraint absences_type_check check (type in ('urlaub','krank','sonder','ausgleich'));

-- Buchungen auf dem Stundenkonto. Nur anhängen, nie ändern oder löschen: Fehler werden durch Gegenbuchung korrigiert.
create table balance_bookings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  minutes int not null check (minutes between -600000 and 600000 and minutes <> 0),
  kind text not null check (kind in ('auszahlung','korrektur','abschluss')),
  note text not null default '' check (length(note) <= 300),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index balance_bookings_idx on balance_bookings(company_id, user_id, day);
grant select, insert on balance_bookings to stundling_app;
alter table balance_bookings enable row level security;
create policy balance_bookings_select on balance_bookings for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy balance_bookings_insert on balance_bookings for insert
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id) and created_by = app_uid());

-- Firmenregel: bis wann verfällt der Resturlaub aus dem Vorjahr? "MM-TT", leer = verfällt nie.
create table company_policy (
  company_id uuid primary key references companies(id) on delete cascade,
  carryover_expiry text not null default '03-31' check (carryover_expiry = '' or carryover_expiry ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  updated_at timestamptz not null default now()
);
grant select, insert, update on company_policy to stundling_app;
alter table company_policy enable row level security;
create policy company_policy_select on company_policy for select using (company_id in (select app_company_ids()));
create policy company_policy_insert on company_policy for insert with check (company_id in (select app_managed_company_ids()));
create policy company_policy_update on company_policy for update
  using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
