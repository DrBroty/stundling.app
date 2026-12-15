-- Schichttausch: Eine Person bietet eine eigene, veröffentlichte Schicht an (offen für alle oder für eine bestimmte Person).
-- Eine Kollegin oder ein Kollege übernimmt, die Leitung genehmigt. Erst dann wechselt die Schicht die Person.
create table shift_swaps (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  shift_id uuid not null references shifts(id) on delete cascade,
  from_user uuid not null references users(id) on delete cascade,
  to_user uuid references users(id) on delete cascade,
  status text not null default 'offen' check (status in ('offen','angenommen','genehmigt','abgelehnt','zurueckgezogen')),
  note text not null default '' check (length(note) <= 300),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Pro Schicht höchstens ein laufender Tausch
create unique index shift_swaps_active on shift_swaps(shift_id) where status in ('offen','angenommen');
create index shift_swaps_company on shift_swaps(company_id, created_at desc);

-- Lesen: alle Mitglieder der Firma (offene Angebote sind für Kollegen gedacht). Schreiben nur über die Funktionen unten.
grant select on shift_swaps to stundling_app;
alter table shift_swaps enable row level security;
create policy shift_swaps_select on shift_swaps for select using (company_id in (select app_company_ids()));

create function swap_offer(p_shift uuid, p_to uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare s shifts; id uuid;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  select * into s from shifts where shifts.id = p_shift;
  if not found or s.user_id is distinct from app_uid() or not s.published then
    raise exception 'Das ist nicht Ihre veröffentlichte Schicht' using errcode = '42501';
  end if;
  if s.starts_at <= now() then raise exception 'zu_spaet' using errcode = '23514'; end if;
  if p_to is not null and (p_to = app_uid() or not exists (select 1 from memberships where company_id = s.company_id and user_id = p_to)) then
    raise exception 'person_fremd' using errcode = '23514';
  end if;
  insert into shift_swaps(company_id, shift_id, from_user, to_user, note)
  values (s.company_id, s.id, app_uid(), p_to, left(coalesce(p_note, ''), 300)) returning shift_swaps.id into id;
  return id;
end $$;

-- Übernehmen: jedes Mitglied der Firma (bei gezieltem Angebot nur die gemeinte Person), nicht die anbietende Person
create function swap_take(p_swap uuid) returns void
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
  update shift_swaps set to_user = app_uid(), status = 'angenommen', updated_at = now() where id = p_swap;
end $$;

-- Zurückziehen (anbietende Person) oder Ablehnen eines gezielten Angebots (gemeinte Person)
create function swap_withdraw(p_swap uuid) returns void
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
  else
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
end $$;

-- Entscheiden: Inhaber/Leitung. Genehmigt = die Schicht gehört ab jetzt der übernehmenden Person.
create function swap_decide(p_swap uuid, p_approve boolean, p_note text) returns void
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
    update shifts set user_id = w.to_user, updated_at = now() where id = s.id;  -- 23P01 bei Überschneidung
    update shift_swaps set status = 'genehmigt', decided_by = app_uid(), decided_at = now(), decision_note = left(coalesce(p_note, ''), 300), updated_at = now() where id = p_swap;
  else
    update shift_swaps set status = 'abgelehnt', decided_by = app_uid(), decided_at = now(), decision_note = left(coalesce(p_note, ''), 300), updated_at = now() where id = p_swap;
  end if;
end $$;

revoke all on function swap_offer(uuid, uuid, text), swap_take(uuid), swap_withdraw(uuid), swap_decide(uuid, boolean, text) from public;
grant execute on function swap_offer(uuid, uuid, text), swap_take(uuid), swap_withdraw(uuid), swap_decide(uuid, boolean, text) to stundling_app;
