-- Kita/Hort: Schließ- und Teamtage, Vor-/Nachbereitungszeit (Verfügungszeit) je Person.
create table closure_days (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  location_id uuid references locations(id) on delete cascade,  -- leer = alle Standorte
  kind text not null check (kind in ('schliesstag', 'teamtag')),
  name text not null check (length(btrim(name)) between 1 and 80),
  from_day date not null,
  to_day date not null,
  created_at timestamptz not null default now(),
  check (to_day >= from_day and to_day - from_day <= 60)
);
create index closure_days_company_idx on closure_days(company_id, from_day);

create function closure_days_check() returns trigger language plpgsql as $$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'Standort gehört nicht zur Firma' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger closure_days_check before insert or update on closure_days for each row execute function closure_days_check();

grant select, insert, delete on closure_days to stundling_app;
alter table closure_days enable row level security;
create policy closure_days_select on closure_days for select using (company_id in (select app_company_ids()));
create policy closure_days_write on closure_days for insert with check (company_id in (select app_managed_company_ids()));
create policy closure_days_delete on closure_days for delete using (company_id in (select app_managed_company_ids()));

-- Verfügungszeit: Minuten pro Woche, die ohne Stempeln als gearbeitet zählen (mittelbare pädagogische Arbeit)
alter table member_settings add column prep_minutes int not null default 0 check (prep_minutes between 0 and 1200);
