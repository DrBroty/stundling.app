-- Feiertage je Standort: Bundesland am Standort (leer = wie Firma), Standort je Mitarbeiter, wählbare Zusatztage.
alter table locations add column state text not null default '' check (state in ('', 'BW','BY','BE','BB','HB','HH','HE','MV','NI','NW','RP','SL','SN','ST','SH','TH'));

alter table member_settings add column location_id uuid references locations(id) on delete set null;

create function member_settings_location_check() returns trigger language plpgsql as $$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'Standort gehört nicht zur Firma' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger member_settings_location_check before insert or update on member_settings for each row execute function member_settings_location_check();

-- Zusatztage, die der Betrieb an- oder abwählt (regionale Feiertage, Heiligabend, Silvester)
create table holiday_options (
  company_id uuid not null references companies(id) on delete cascade,
  key text not null check (key in ('mariae_himmelfahrt', 'friedensfest', 'fronleichnam_regional', 'heiligabend', 'silvester')),
  enabled boolean not null default true,
  primary key (company_id, key)
);
grant select, insert, update, delete on holiday_options to stundling_app;
alter table holiday_options enable row level security;
create policy holiday_options_select on holiday_options for select using (company_id in (select app_company_ids()));
create policy holiday_options_write on holiday_options for all
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()));
