-- Pflege/Kita/Hort: Qualifikation, Springerpool, Betreuungsschlüssel (Mindestbesetzung je Zeitfenster).
alter table member_settings
  add column qualification text not null default '' check (qualification in ('', 'fachkraft', 'ergaenzung', 'hilfskraft')),
  add column springer boolean not null default false;

create table staffing_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  location_id uuid references locations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  children int not null check (children between 0 and 500),
  -- Kinder (oder Bewohner) je Kraft, z. B. 10 für 1:10
  ratio numeric(4,1) not null check (ratio > 0 and ratio <= 100),
  from_time time not null,
  to_time time not null,
  weekdays smallint[] not null default '{1,2,3,4,5}' check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(weekdays) > 0),
  min_qualified int not null default 0 check (min_qualified between 0 and 100),
  created_at timestamptz not null default now(),
  check (to_time > from_time)
);
create index staffing_rules_company_idx on staffing_rules(company_id);

create function staffing_rules_check() returns trigger language plpgsql as $$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'Standort gehört nicht zur Firma' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger staffing_rules_check before insert or update on staffing_rules for each row execute function staffing_rules_check();

grant select, insert, update, delete on staffing_rules to stundling_app;
alter table staffing_rules enable row level security;
create policy staffing_rules_all on staffing_rules for all
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()));
