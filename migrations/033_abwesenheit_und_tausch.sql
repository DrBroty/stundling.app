-- Abwesenheit und Schichttausch: weniger preisgeben, Krankheit im Urlaub, kein Tausch in eine Abwesenheit.

-- 1) Teamkalender: Kollegen sehen bei anderen nur „abwesend“. Die Art sehen nur die Person selbst und die Leitung.
--    Ausgeschiedene erscheinen nicht mehr.
create or replace function team_absences(cid uuid, d1 date, d2 date)
  returns table(user_id uuid, name text, kind text, from_day date, to_day date)
  language sql stable security definer set search_path = public, pg_temp as
$$ select a.user_id, u.name,
          case when a.user_id = app_uid() or cid in (select app_managed_company_ids()) then a.type else 'abwesend' end,
          a.from_day, a.to_day
   from absences a join users u on u.id = a.user_id
   join memberships m on m.company_id = a.company_id and m.user_id = a.user_id
   where a.company_id = cid and cid in (select app_company_ids())
     and a.status in ('genehmigt','gemeldet') and a.from_day <= d2 and a.to_day >= d1
   order by u.name, a.from_day $$;

-- 2) Wächter: begonnenen, genehmigten Urlaub kann man nicht selbst stornieren (außer Inhaber).
--    Funktionen, die als Eigentümer der Tabelle laufen (absence_make_room), prüfen ihre Rechte selbst.
create or replace function absences_guard() returns trigger language plpgsql as $$
declare
  r member_role := app_role_in(new.company_id);
  internal boolean := current_user = (select pg_get_userbyid(relowner) from pg_class where oid = 'absences'::regclass);
begin
  if (tg_op = 'INSERT' or new.user_id <> old.user_id or new.company_id <> old.company_id)
     and not exists (select 1 from memberships where company_id = new.company_id and user_id = new.user_id) then
    raise exception 'Person gehört nicht zur Firma' using errcode = '23514';
  end if;
  if internal then return new; end if;
  if tg_op = 'INSERT' then
    if r = 'employee' and (new.user_id <> app_uid() or new.status not in ('beantragt','gemeldet')) then
      raise exception 'Mitarbeiter dürfen nur eigene Anträge stellen' using errcode = '42501';
    end if;
  elsif new.status <> old.status then
    if r = 'employee' and new.status <> 'storniert' then
      raise exception 'Mitarbeiter dürfen nur stornieren' using errcode = '42501';
    end if;
    if r = 'employee' and old.status not in ('beantragt','genehmigt','gemeldet') then
      raise exception 'Nicht mehr änderbar' using errcode = '42501';
    end if;
    if new.status = 'storniert' and old.status = 'genehmigt' and new.user_id = app_uid() and r <> 'owner'
       and old.from_day <= (now() at time zone 'Europe/Berlin')::date then
      raise exception 'Schon begonnen' using errcode = '42501';
    end if;
  end if;
  -- Leitung darf sich den eigenen Antrag nicht selbst genehmigen (der Inhaber schon, es gibt sonst niemanden)
  if new.status in ('genehmigt','abgelehnt') and new.user_id = app_uid() and r <> 'owner' then
    raise exception 'Eigenen Antrag kann nur ein anderer genehmigen' using errcode = '42501';
  end if;
  return new;
end $$;

-- 3) Krank im Urlaub (§ 9 BUrlG): Urlaub in diesem Zeitraum wird gekürzt oder geteilt, die Tage sind wieder frei.
--    Nur für die Person selbst oder die Leitung ihrer Firma. Gibt die Zahl der geänderten Urlaube zurück.
create function absence_make_room(cid uuid, uid uuid, d1 date, d2 date) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare a absences; n int := 0;
begin
  if app_uid() is null or d2 < d1
     or not (cid in (select app_managed_company_ids()) or (uid = app_uid() and cid in (select app_company_ids()))) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  for a in select * from absences where company_id = cid and user_id = uid and type = 'urlaub' and status in ('beantragt','genehmigt')
             and from_day <= d2 and to_day >= d1 order by from_day for update loop
    n := n + 1;
    if a.from_day < d1 then
      update absences set to_day = d1 - 1, updated_at = now() where id = a.id;
    elsif a.to_day > d2 then
      update absences set from_day = d2 + 1, updated_at = now() where id = a.id;
    else
      update absences set status = 'storniert', updated_at = now() where id = a.id;
    end if;
    if a.from_day < d1 and a.to_day > d2 then
      insert into absences(company_id, user_id, type, from_day, to_day, status, note, decided_by, decided_at, decision_note, created_by, created_at)
      values (a.company_id, a.user_id, a.type, d2 + 1, a.to_day, a.status, a.note, a.decided_by, a.decided_at, a.decision_note, a.created_by, a.created_at);
    end if;
  end loop;
  return n;
end $$;
revoke all on function absence_make_room(uuid, uuid, date, date) from public;
grant execute on function absence_make_room(uuid, uuid, date, date) to stundling_app;

-- 4) Schichttausch: wer an dem Tag Urlaub hat oder krank ist, kann die Schicht nicht übernehmen.
create function app_absent_on(cid uuid, uid uuid, at timestamptz) returns boolean
language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from absences where company_id = cid and user_id = uid and status in ('genehmigt','gemeldet')
     and (at at time zone 'Europe/Berlin')::date between from_day and to_day) $$;
revoke all on function app_absent_on(uuid, uuid, timestamptz) from public;

create or replace function swap_take(p_swap uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare w shift_swaps; s shifts;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  select * into w from shift_swaps where id = p_swap for update;
  if not found or w.status <> 'offen' then raise exception 'nicht_offen' using errcode = '23514'; end if;
  if w.from_user = app_uid() or (w.to_user is not null and w.to_user <> app_uid())
     or not exists (select 1 from memberships where company_id = w.company_id and user_id = app_uid()) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  select * into s from shifts where id = w.shift_id;
  if s.starts_at <= now() then raise exception 'zu_spaet' using errcode = '23514'; end if;
  if app_absent_on(w.company_id, app_uid(), s.starts_at) then raise exception 'abwesend' using errcode = '23514'; end if;
  update shift_swaps set to_user = app_uid(), status = 'angenommen', updated_at = now() where id = p_swap;
end $$;

-- Ein gezieltes Angebot kann die gemeinte Person auch ablehnen.
create or replace function swap_withdraw(p_swap uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare w shift_swaps;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  select * into w from shift_swaps where id = p_swap for update;
  if not found or w.status not in ('offen','angenommen') then raise exception 'nicht_offen' using errcode = '23514'; end if;
  if w.from_user = app_uid() then
    update shift_swaps set status = 'zurueckgezogen', updated_at = now() where id = p_swap;
  elsif w.status = 'angenommen' and w.to_user = app_uid() then
    -- Wer übernommen hat, kann wieder abspringen: das Angebot ist wieder offen
    update shift_swaps set status = 'offen', to_user = null, updated_at = now() where id = p_swap;
  elsif w.status = 'offen' and w.to_user = app_uid() then
    -- Gezieltes Angebot: die gemeinte Person lehnt ab
    update shift_swaps set status = 'abgelehnt', decided_by = app_uid(), decided_at = now(), updated_at = now() where id = p_swap;
  else
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
end $$;

create or replace function swap_decide(p_swap uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare w shift_swaps; s shifts; r member_role;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  select * into w from shift_swaps where id = p_swap for update;
  if not found or w.status <> 'angenommen' then raise exception 'nicht_offen' using errcode = '23514'; end if;
  r := app_role_in(w.company_id);
  if r is null or r not in ('owner','manager') then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  -- Eigene Beteiligung: nur der Inhaber darf selbst entscheiden
  if r <> 'owner' and app_uid() in (w.from_user, w.to_user) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if p_approve then
    select * into s from shifts where id = w.shift_id for update;
    if not found or s.user_id is distinct from w.from_user then raise exception 'schicht_geaendert' using errcode = '23514'; end if;
    if app_absent_on(w.company_id, w.to_user, s.starts_at) then raise exception 'abwesend' using errcode = '23514'; end if;
    update shifts set user_id = w.to_user, updated_at = now() where id = s.id;  -- 23P01 bei Überschneidung
    update shift_swaps set status = 'genehmigt', decided_by = app_uid(), decided_at = now(), decision_note = left(coalesce(p_note, ''), 300), updated_at = now() where id = p_swap;
  else
    update shift_swaps set status = 'abgelehnt', decided_by = app_uid(), decided_at = now(), decision_note = left(coalesce(p_note, ''), 300), updated_at = now() where id = p_swap;
  end if;
end $$;
