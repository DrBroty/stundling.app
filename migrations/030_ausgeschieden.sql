-- Ausscheiden aus einer Firma: sauber aufräumen, Zeiten bleiben für die Leitung abrufbar (ArbZG § 16 Abs. 2).
-- Außerdem: Überschneidungen gelten je Firma, nie über Firmengrenzen hinweg.

-- 1) Überschneidung nur innerhalb derselben Firma prüfen
alter table shifts drop constraint shifts_no_overlap;
alter table shifts add constraint shifts_no_overlap
  exclude using gist (company_id with =, user_id with =, tstzrange(starts_at, ends_at) with &&) where (user_id is not null);

do $$ declare n text; begin
  for n in select conname from pg_constraint where conrelid = 'absences'::regclass and contype = 'x' loop
    execute format('alter table absences drop constraint %I', n);
  end loop;
end $$;
alter table absences add constraint absences_no_overlap
  exclude using gist (company_id with =, user_id with =, daterange(from_day, to_day, '[]') with &&)
  where (status in ('beantragt','genehmigt','gemeldet'));

-- 2) Mitgliedschaft nur prüfen, wenn Person oder Firma neu gesetzt wird. Alte Zeilen Ausgeschiedener bleiben änderbar.
create or replace function shifts_check() returns trigger language plpgsql security definer set search_path = public, pg_temp as
$$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'standort_fremd' using errcode = '23514';
  end if;
  if new.user_id is not null
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id or new.company_id <> old.company_id)
     and not exists (select 1 from memberships where company_id = new.company_id and user_id = new.user_id) then
    raise exception 'person_fremd' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function absences_guard() returns trigger language plpgsql as $$
declare r member_role := app_role_in(new.company_id);
begin
  if (tg_op = 'INSERT' or new.user_id <> old.user_id or new.company_id <> old.company_id)
     and not exists (select 1 from memberships where company_id = new.company_id and user_id = new.user_id) then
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

-- 3) Ausgeschiedene Personen: nur wer, welche Rolle, von wann bis wann. Schreiben nur über die Trigger unten.
create table former_members (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role member_role not null,
  joined_at timestamptz not null,
  left_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
grant select on former_members to stundling_app;
alter table former_members enable row level security;
create policy former_members_select on former_members for select using (company_id in (select app_managed_company_ids()));

-- Namen Ausgeschiedener für Inhaber und Leitung der Firma (ohne E-Mail, Adresse, Geburtstag)
create function former_people(cid uuid) returns table(user_id uuid, name text, role member_role, left_at timestamptz)
  language sql stable security definer set search_path = public, pg_temp as
$$ select f.user_id, u.name, f.role, f.left_at from former_members f join users u on u.id = f.user_id
   where f.company_id = cid and cid in (select app_managed_company_ids()) order by u.name, f.left_at $$;
revoke all on function former_people(uuid) from public;
grant execute on function former_people(uuid) to stundling_app;

-- Räumt für eine Person in einer Firma auf: laufende Uhr beenden (mit Protokoll), künftige Schichten offen,
-- laufende Tausche schließen, offene Anträge stornieren, PIN löschen. Nicht für die App aufrufbar.
create function member_cleanup(cid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare e work_entries; n work_entries;
  iso constant text := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
begin
  for e in select * from work_entries where company_id = cid and user_id = uid and ended_at is null and deleted_at is null for update loop
    update work_entries set
      ended_at = greatest(now(), started_at + interval '1 second'),
      break_seconds = break_seconds + case when break_started_at is null then 0 else greatest(0, extract(epoch from (now() - break_started_at)))::int end,
      break_started_at = null, updated_at = now(),
      time_flag = case when now() - started_at > interval '12 hours' then 'unsicher' else time_flag end
    where id = e.id returning * into n;
    insert into work_audit(entry_id, company_id, user_id, actor_id, action, reason, before, after)
    values (e.id, cid, uid, app_uid(), 'korrektur', 'Laufende Uhr beendet: Person hat die Firma verlassen',
      jsonb_build_object('startedAt', to_char(e.started_at at time zone 'UTC', iso), 'endedAt', null, 'breakSeconds', e.break_seconds, 'note', e.note),
      jsonb_build_object('startedAt', to_char(n.started_at at time zone 'UTC', iso), 'endedAt', to_char(n.ended_at at time zone 'UTC', iso), 'breakSeconds', n.break_seconds, 'note', n.note));
  end loop;
  update shift_swaps set status = 'zurueckgezogen', updated_at = now()
    where company_id = cid and status in ('offen','angenommen') and (from_user = uid or (to_user = uid and status = 'offen'));
  update shift_swaps set status = 'offen', to_user = null, updated_at = now()
    where company_id = cid and status = 'angenommen' and to_user = uid;
  update shifts set user_id = null, updated_at = now() where company_id = cid and user_id = uid and starts_at > now();
  update absences set status = 'storniert', updated_at = now() where company_id = cid and user_id = uid and status = 'beantragt';
  delete from member_pins where company_id = cid and user_id = uid;
end $$;
revoke all on function member_cleanup(uuid, uuid) from public;

create function memberships_left() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Firma oder Person wird gerade ganz gelöscht: nichts aufzuräumen
  if not exists (select 1 from companies where id = old.company_id) or not exists (select 1 from users where id = old.user_id) then
    return null;
  end if;
  insert into former_members(company_id, user_id, role, joined_at) values (old.company_id, old.user_id, old.role, old.created_at)
  on conflict (company_id, user_id) do update set role = excluded.role, left_at = now();
  perform member_cleanup(old.company_id, old.user_id);
  return null;
end $$;
revoke all on function memberships_left() from public;
create trigger memberships_left after delete on memberships for each row execute function memberships_left();

create function memberships_back() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from former_members where company_id = new.company_id and user_id = new.user_id;
  return null;
end $$;
revoke all on function memberships_back() from public;
create trigger memberships_back after insert on memberships for each row execute function memberships_back();

-- Bestand: Wer schon früher entfernt wurde und Zeiten hat, wird nachgetragen und aufgeräumt.
insert into former_members(company_id, user_id, role, joined_at, left_at)
  select w.company_id, w.user_id, 'employee', min(w.started_at), max(coalesce(w.ended_at, w.started_at)) from work_entries w
  where not exists (select 1 from memberships m where m.company_id = w.company_id and m.user_id = w.user_id)
  group by w.company_id, w.user_id;
do $$ declare x record; begin
  for x in
    select company_id, user_id from work_entries where ended_at is null and deleted_at is null
    union select company_id, user_id from shifts where user_id is not null and starts_at > now()
    union select company_id, user_id from absences where status = 'beantragt'
    union select company_id, user_id from member_pins
  loop
    if not exists (select 1 from memberships m where m.company_id = x.company_id and m.user_id = x.user_id) then
      perform member_cleanup(x.company_id, x.user_id);
    end if;
  end loop;
end $$;

-- 4) Leitung darf Zeiten Ausgeschiedener weiter korrigieren, freigeben und unterschreiben (nur in der eigenen Firma).
create function app_was_member(cid uuid, uid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from memberships where company_id = cid and user_id = uid)
       or exists(select 1 from former_members where company_id = cid and user_id = uid) $$;
revoke all on function app_was_member(uuid, uuid) from public;
grant execute on function app_was_member(uuid, uuid) to stundling_app;

drop policy work_entries_update on work_entries;
create policy work_entries_update on work_entries for update
  using ((user_id = app_uid() and app_is_member(company_id, user_id)) or company_id in (select app_managed_company_ids()))
  with check ((user_id = app_uid() and app_is_member(company_id, user_id))
    or (company_id in (select app_managed_company_ids()) and app_was_member(company_id, user_id)));

drop policy work_audit_insert on work_audit;
create policy work_audit_insert on work_audit for insert with check (
  actor_id = app_uid()
  and ((user_id = app_uid() and app_is_member(company_id, user_id))
    or (company_id in (select app_managed_company_ids()) and app_was_member(company_id, user_id)))
);

drop policy month_approvals_insert on month_approvals;
create policy month_approvals_insert on month_approvals for insert with check (
  company_id in (select app_managed_company_ids()) and app_was_member(company_id, user_id)
  and approved_by = app_uid() and revoked_at is null
  and (user_id <> app_uid() or app_role_in(company_id) = 'owner')
);

drop policy month_signatures_insert on month_signatures;
create policy month_signatures_insert on month_signatures for insert with check (
  signer_id = app_uid() and (
    (signer_role = 'employee' and user_id = app_uid() and app_is_member(company_id, user_id))
    or (signer_role = 'lead' and company_id in (select app_managed_company_ids()) and app_was_member(company_id, user_id)
        and (user_id <> app_uid() or app_role_in(company_id) = 'owner'))
  )
);

-- 5) Konto löschen: Geräte-Kennungen und Push-Einstellungen der Person entfernen dürfen
grant delete on push_prefs, stamp_sync, stamp_sync_devices to stundling_app;
create policy stamp_sync_delete on stamp_sync for delete using (user_id = app_uid());
create policy stamp_sync_devices_delete on stamp_sync_devices for delete using (user_id = app_uid());

-- 6) Erinnerungen gehen nur an aktive Mitglieder der Firma
create or replace function push_claim_reminders() returns table(user_id uuid, shift_id uuid, starts_at timestamptz, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from push_log where created_at < now() - interval '14 days';
  return query
  with due as (
    select sh.id, sh.user_id as uid, sh.starts_at as st, sh.company_id from shifts sh
    join memberships m on m.company_id = sh.company_id and m.user_id = sh.user_id
    where sh.published and sh.user_id is not null
      and sh.starts_at <= now() - interval '10 minutes' and sh.starts_at > now() - interval '60 minutes'
      and not exists (select 1 from work_entries w where w.user_id = sh.user_id and w.company_id = sh.company_id and w.deleted_at is null
                      and w.started_at >= sh.starts_at - interval '60 minutes' and w.started_at < sh.ends_at)
      and not exists (select 1 from absences a where a.user_id = sh.user_id and a.company_id = sh.company_id and a.status in ('genehmigt', 'gemeldet')
                      and (sh.starts_at at time zone 'Europe/Berlin')::date between a.from_day and a.to_day)
  ), claimed as (
    insert into push_log(key) select 'reminder:' || d.id from due d on conflict do nothing returning key
  )
  select d.uid, d.id, d.st, s.endpoint, s.p256dh, s.auth
  from due d join claimed c on c.key = 'reminder:' || d.id
  join push_subscriptions s on s.user_id = d.uid
  left join push_prefs p on p.user_id = d.uid
  where coalesce(p.reminder, true);
end $$;
