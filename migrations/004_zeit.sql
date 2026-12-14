-- 0.0.2.0 Zeiterfassung. Jede Tabelle hat RLS (Mandantentrennung).

create function app_is_member(cid uuid, uid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from memberships where company_id = cid and user_id = uid) $$;
revoke all on function app_is_member(uuid, uuid) from public;
grant execute on function app_is_member(uuid, uuid) to stundling_app;

-- Zeiteinträge. Werden nie gelöscht: Stornieren setzt deleted_at (mit Protokoll).
-- Kein Fremdschlüssel auf memberships: Einträge bleiben erhalten, wenn jemand die Firma verlässt.
create table work_entries (
  id uuid primary key,
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  break_seconds int not null default 0 check (break_seconds >= 0),
  break_started_at timestamptz,
  note text not null default '' check (length(note) <= 500),
  source text not null check (source in ('timer','manual')),
  created_by uuid references users(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at),
  check (break_started_at is null or ended_at is null)
);
-- Pro Person höchstens ein laufender Eintrag
create unique index work_entries_running on work_entries(user_id) where ended_at is null and deleted_at is null;
create index work_entries_user_idx on work_entries(company_id, user_id, started_at);

-- Änderungsprotokoll: nur anhängen, nie ändern oder löschen.
create table work_audit (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references work_entries(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  actor_id uuid references users(id) on delete set null,
  action text not null check (action in ('nachtrag','korrektur','storno')),
  reason text not null check (length(btrim(reason)) >= 3 and length(reason) <= 500),
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index work_audit_entry_idx on work_audit(entry_id, created_at);

-- Soll-Stunden je Person und Firma (ohne Zeile gelten 40 h/Woche, Start am Beitrittstag)
create table member_settings (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  weekly_minutes int not null default 2400 check (weekly_minutes between 0 and 4200),
  balance_start_minutes int not null default 0 check (balance_start_minutes between -600000 and 600000),
  start_date date,
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

grant select, insert on work_entries, work_audit to stundling_app;
grant update (started_at, ended_at, break_seconds, break_started_at, note, deleted_at, updated_at) on work_entries to stundling_app;
grant select, insert, update on member_settings to stundling_app;

alter table work_entries enable row level security;
alter table work_audit enable row level security;
alter table member_settings enable row level security;

-- Eigene Einträge, und die Leitung sieht alle ihrer Firma
create policy work_entries_select on work_entries for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy work_entries_insert on work_entries for insert with check (
  app_is_member(company_id, user_id) and created_by = app_uid()
  and (user_id = app_uid() or company_id in (select app_managed_company_ids()))
);
create policy work_entries_update on work_entries for update
  using ((user_id = app_uid() and app_is_member(company_id, user_id)) or company_id in (select app_managed_company_ids()))
  with check (app_is_member(company_id, user_id)
    and (user_id = app_uid() or company_id in (select app_managed_company_ids())));

create policy work_audit_select on work_audit for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy work_audit_insert on work_audit for insert with check (
  actor_id = app_uid() and app_is_member(company_id, user_id)
  and (user_id = app_uid() or company_id in (select app_managed_company_ids()))
);

create policy member_settings_select on member_settings for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy member_settings_insert on member_settings for insert
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id));
create policy member_settings_update on member_settings for update
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id));
