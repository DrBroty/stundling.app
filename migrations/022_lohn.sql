-- Stundenlohn, Minijob-Kennzeichen und Zuschlagssätze. Nur Inhaber und Leitung sehen und ändern das (RLS).
create table member_pay (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  hourly_cents int not null default 0 check (hourly_cents between 0 and 100000),
  minijob boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
grant select, insert, update on member_pay to stundling_app;
alter table member_pay enable row level security;
create policy member_pay_select on member_pay for select using (company_id in (select app_managed_company_ids()));
create policy member_pay_insert on member_pay for insert
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id));
create policy member_pay_update on member_pay for update
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id));

-- Zuschläge in Prozent vom Stundenlohn (Voreinstellung: steuerfreie Höchstsätze nach § 3b EStG)
create table company_pay (
  company_id uuid primary key references companies(id) on delete cascade,
  night_pct smallint not null default 25 check (night_pct between 0 and 300),
  sunday_pct smallint not null default 50 check (sunday_pct between 0 and 300),
  holiday_pct smallint not null default 125 check (holiday_pct between 0 and 300),
  updated_at timestamptz not null default now()
);
grant select, insert, update on company_pay to stundling_app;
alter table company_pay enable row level security;
create policy company_pay_select on company_pay for select using (company_id in (select app_managed_company_ids()));
create policy company_pay_insert on company_pay for insert with check (company_id in (select app_managed_company_ids()));
create policy company_pay_update on company_pay for update
  using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
