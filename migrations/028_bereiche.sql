-- Bereiche (z. B. Service, Küche, Bar): Namen mit Farbe. Schichten tragen den Namen im Titel, die Farbe kommt von hier.
create table areas (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  tone smallint not null default 1 check (tone between 0 and 4),
  created_at timestamptz not null default now(),
  unique (company_id, name)
);
create index areas_company_idx on areas(company_id);

grant select, insert, update, delete on areas to stundling_app;
alter table areas enable row level security;
create policy areas_select on areas for select using (company_id in (select app_company_ids()));
create policy areas_insert on areas for insert with check (company_id in (select app_managed_company_ids()));
create policy areas_update on areas for update using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
create policy areas_delete on areas for delete using (company_id in (select app_managed_company_ids()));
