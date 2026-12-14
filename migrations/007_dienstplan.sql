-- 0.0.4.0 Dienstplan: Standorte, Schichtvorlagen, Schichten. Alle Tabellen mit RLS.
create extension if not exists btree_gist;

create table locations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index locations_name on locations(company_id, lower(name));

create table shift_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 600),
  location_id uuid references locations(id) on delete set null,
  created_at timestamptz not null default now(),
  check (start_time <> end_time)
);
create unique index shift_templates_name on shift_templates(company_id, lower(name));

-- Schichten. user_id leer = offene Schicht. Entwürfe (published = false) sehen nur Inhaber und Leitung.
create table shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  location_id uuid references locations(id) on delete set null,
  user_id uuid references users(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 600),
  title text not null default '' check (length(title) <= 80),
  note text not null default '' check (length(note) <= 500),
  published boolean not null default false,
  series_id uuid,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '24 hours'),
  -- Eine Person kann nicht zwei Schichten gleichzeitig haben (auch nicht als Entwurf)
  constraint shifts_no_overlap exclude using gist (user_id with =, tstzrange(starts_at, ends_at) with &&) where (user_id is not null)
);
create index shifts_company_time on shifts(company_id, starts_at);
create index shifts_user_time on shifts(user_id, starts_at);
create index shifts_series on shifts(series_id) where series_id is not null;

-- Standort und Person müssen zur gleichen Firma gehören
create function shifts_check() returns trigger language plpgsql security definer set search_path = public, pg_temp as
$$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'standort_fremd' using errcode = '23514';
  end if;
  if new.user_id is not null and not exists (select 1 from memberships where company_id = new.company_id and user_id = new.user_id) then
    raise exception 'person_fremd' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function shifts_check() from public;
create trigger shifts_check before insert or update on shifts for each row execute function shifts_check();

create function templates_check() returns trigger language plpgsql security definer set search_path = public, pg_temp as
$$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'standort_fremd' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function templates_check() from public;
create trigger templates_check before insert or update on shift_templates for each row execute function templates_check();

grant select, insert, update, delete on locations, shift_templates, shifts to stundling_app;
alter table locations enable row level security;
alter table shift_templates enable row level security;
alter table shifts enable row level security;

-- Standorte und Vorlagen: alle Mitglieder lesen, nur Inhaber/Leitung schreiben
create policy locations_select on locations for select using (company_id in (select app_company_ids()));
create policy locations_write on locations for all
  using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
create policy templates_select on shift_templates for select using (company_id in (select app_company_ids()));
create policy templates_write on shift_templates for all
  using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));

-- Schichten: Leitung sieht alles, Mitglieder nur Veröffentlichtes ihrer Firma (Teamplan)
create policy shifts_select on shifts for select using (
  company_id in (select app_managed_company_ids())
  or (published and company_id in (select app_company_ids()))
);
create policy shifts_insert on shifts for insert
  with check (company_id in (select app_managed_company_ids()) and created_by = app_uid());
create policy shifts_update on shifts for update
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()));
create policy shifts_delete on shifts for delete using (company_id in (select app_managed_company_ids()));

-- Namen der Teammitglieder für den Teamplan (ohne E-Mail). Nur für Mitglieder der Firma.
create function plan_people(cid uuid) returns table(user_id uuid, name text)
  language sql stable security definer set search_path = public, pg_temp as
$$ select m.user_id, u.name from memberships m join users u on u.id = m.user_id
   where m.company_id = cid and cid in (select app_company_ids()) order by u.name $$;
revoke all on function plan_people(uuid) from public;
grant execute on function plan_people(uuid) to stundling_app;
