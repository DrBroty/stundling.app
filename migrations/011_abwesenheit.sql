-- Urlaub, Krankmeldung, Sonderurlaub. Feiertage werden im Code je Bundesland berechnet (companies.state).
create extension if not exists btree_gist;

alter table member_settings add column vacation_days numeric(4,1) not null default 30 check (vacation_days between 0 and 366);

-- Resturlaub aus dem Vorjahr (Übertrag), von der Leitung gepflegt
create table vacation_carryover (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  year int not null check (year between 2000 and 2200),
  days numeric(4,1) not null check (days between 0 and 366),
  primary key (company_id, user_id, year)
);

create table absences (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  type text not null check (type in ('urlaub','krank','sonder')),
  from_day date not null,
  to_day date not null,
  status text not null check (status in ('beantragt','genehmigt','abgelehnt','storniert','gemeldet')),
  note text not null default '' check (length(note) <= 500),
  -- Krankmeldung: nur der Hinweis zum Attest, nie eine Diagnose
  attest text not null default 'keiner' check (attest in ('keiner','nachgereicht','liegt_vor')),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 500),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_day >= from_day),
  check (to_day - from_day <= 366),
  check (type = 'krank' or status <> 'gemeldet'),
  check (type <> 'krank' or status in ('gemeldet','storniert')),
  check (type = 'krank' or attest = 'keiner'),
  -- Eine Person kann nicht zweimal gleichzeitig abwesend sein
  exclude using gist (user_id with =, daterange(from_day, to_day, '[]') with &&)
    where (status in ('beantragt','genehmigt','gemeldet'))
);
create index absences_company_idx on absences(company_id, from_day);
create index absences_user_idx on absences(user_id, from_day);

-- Wer darf was? (zusätzlich zu RLS, damit Mitarbeiter sich nichts genehmigen)
create function absences_guard() returns trigger language plpgsql as $$
declare r member_role := app_role_in(new.company_id);
begin
  if not exists (select 1 from memberships where company_id = new.company_id and user_id = new.user_id) then
    raise exception 'Person gehört nicht zur Firma' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    if r = 'employee' and (new.user_id <> app_uid() or new.status not in ('beantragt','gemeldet')) then
      raise exception 'Mitarbeiter dürfen nur eigene Anträge stellen' using errcode = '42501';
    end if;
  else
    if new.status <> old.status then
      if r = 'employee' and new.status <> 'storniert' then
        raise exception 'Mitarbeiter dürfen nur stornieren' using errcode = '42501';
      end if;
      if r = 'employee' and old.status not in ('beantragt','genehmigt','gemeldet') then
        raise exception 'Nicht mehr änderbar' using errcode = '42501';
      end if;
    end if;
  end if;
  -- Leitung darf sich den eigenen Antrag nicht selbst genehmigen (der Inhaber schon, es gibt sonst niemanden)
  if new.status in ('genehmigt','abgelehnt') and new.user_id = app_uid() and r <> 'owner' then
    raise exception 'Eigenen Antrag kann nur ein anderer genehmigen' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger absences_guard before insert or update on absences for each row execute function absences_guard();

grant select, insert on absences to stundling_app;
grant update (status, decided_by, decided_at, decision_note, attest, updated_at) on absences to stundling_app;
grant select, insert, update on vacation_carryover to stundling_app;
alter table absences enable row level security;
alter table vacation_carryover enable row level security;

create policy absences_select on absences for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy absences_insert on absences for insert with check (
  app_is_member(company_id, user_id) and created_by = app_uid()
  and (user_id = app_uid() or company_id in (select app_managed_company_ids()))
);
create policy absences_update on absences for update
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()))
  with check (user_id = app_uid() or company_id in (select app_managed_company_ids()));

create policy carryover_select on vacation_carryover for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy carryover_write on vacation_carryover for insert
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id));
create policy carryover_update on vacation_carryover for update
  using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));

-- Teamkalender: Kollegen sehen nur „abwesend“, nie Krankheit. Nur genehmigte/gemeldete, nur für Firmenmitglieder.
create function team_absences(cid uuid, d1 date, d2 date)
  returns table(user_id uuid, name text, kind text, from_day date, to_day date)
  language sql stable security definer set search_path = public, pg_temp as
$$ select a.user_id, u.name,
          case when a.type = 'krank' and cid not in (select app_managed_company_ids()) and a.user_id <> app_uid()
               then 'abwesend' else a.type end,
          a.from_day, a.to_day
   from absences a join users u on u.id = a.user_id
   where a.company_id = cid and cid in (select app_company_ids())
     and a.status in ('genehmigt','gemeldet') and a.from_day <= d2 and a.to_day >= d1
   order by u.name, a.from_day $$;
revoke all on function team_absences(uuid, date, date) from public;
grant execute on function team_absences(uuid, date, date) to stundling_app;
