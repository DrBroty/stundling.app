-- Tablet-Stempeluhr (Terminal): Tablet zeigt einen QR-Code, der einmal und nur 2 Minuten gilt.
-- Die Person scannt ihn mit dem eigenen Handy (angemeldet) und bestätigt. Mehrere Terminals pro Firma.
create table terminals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  location_id uuid references locations(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 60),
  -- Koppeln: Einmal-Link (nur der Hash liegt hier), danach hat das Tablet einen Geräteschlüssel (ebenfalls nur als Hash)
  pair_hash text unique,
  pair_expires_at timestamptz,
  device_hash text unique,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);
create index terminals_company_idx on terminals(company_id);

create function terminals_check() returns trigger language plpgsql as $$
begin
  if new.location_id is not null and not exists (select 1 from locations where id = new.location_id and company_id = new.company_id) then
    raise exception 'Standort gehört nicht zur Firma' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger terminals_check before insert or update on terminals for each row execute function terminals_check();

create table terminal_codes (
  code_hash text primary key,
  terminal_id uuid not null references terminals(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references users(id) on delete set null,
  action text check (action in ('start', 'stop')),
  created_at timestamptz not null default now()
);
create index terminal_codes_terminal_idx on terminal_codes(terminal_id, created_at);

-- Leitung verwaltet Terminals (Hashes bleiben ungelesen); Codes nur über Funktionen
grant select (id, company_id, location_id, name, pair_expires_at, last_seen_at, revoked_at, created_at) on terminals to stundling_app;
grant insert (company_id, location_id, name, pair_hash, pair_expires_at) on terminals to stundling_app;
grant update (name, location_id, revoked_at, pair_hash, pair_expires_at) on terminals to stundling_app;
grant delete on terminals to stundling_app;
alter table terminals enable row level security;
alter table terminal_codes enable row level security;
create policy terminals_select on terminals for select using (company_id in (select app_managed_company_ids()));
create policy terminals_insert on terminals for insert with check (company_id in (select app_managed_company_ids()));
create policy terminals_update on terminals for update using (company_id in (select app_managed_company_ids())) with check (company_id in (select app_managed_company_ids()));
create policy terminals_delete on terminals for delete using (company_id in (select app_managed_company_ids()));

-- Tablet koppelt sich mit dem Einmal-Link
create function terminal_pair(p_pair_hash text, p_device_hash text) returns table(id uuid, name text)
language sql security definer set search_path = public, pg_temp as $$
  update terminals set device_hash = p_device_hash, pair_hash = null, pair_expires_at = null, last_seen_at = now()
  where pair_hash = p_pair_hash and pair_expires_at > now() and revoked_at is null
  returning terminals.id, terminals.name;
$$;

create function terminal_by_device(p_device_hash text) returns table(id uuid, name text, company_name text)
language sql security definer set search_path = public, pg_temp as $$
  with t as (
    update terminals set last_seen_at = now() where device_hash = p_device_hash and revoked_at is null returning terminals.id, terminals.name, terminals.company_id
  ) select t.id, t.name, c.name from t join companies c on c.id = t.company_id;
$$;

-- Neuer Code: nur einer gilt gleichzeitig (ältere ungenutzte verfallen sofort)
create function terminal_new_code(p_device_hash text, p_code_hash text, p_ttl_seconds int) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare tid uuid; exp timestamptz;
begin
  select id into tid from terminals where device_hash = p_device_hash and revoked_at is null;
  if tid is null then return null; end if;
  delete from terminal_codes where terminal_id = tid and used_at is null;
  delete from terminal_codes where terminal_id = tid and created_at < now() - interval '1 day';
  exp := now() + make_interval(secs => least(greatest(p_ttl_seconds, 10), 300));
  insert into terminal_codes(code_hash, terminal_id, expires_at) values (p_code_hash, tid, exp);
  update terminals set last_seen_at = now() where id = tid;
  return exp;
end $$;

-- Tablet fragt: wurde der Code benutzt?
create function terminal_code_status(p_device_hash text, p_code_hash text) returns table(state text, user_name text, action text, at timestamptz)
language sql security definer set search_path = public, pg_temp as $$
  select case when k.used_at is not null then 'used' when k.expires_at <= now() then 'expired' else 'open' end,
         u.name, k.action, k.used_at
  from terminal_codes k join terminals t on t.id = k.terminal_id left join users u on u.id = k.used_by
  where k.code_hash = p_code_hash and t.device_hash = p_device_hash and t.revoked_at is null;
$$;

-- Handy: Code ansehen (angemeldet) und einlösen
create function terminal_peek(p_code_hash text) returns table(company_id uuid, company_name text, terminal_name text, state text, member boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.company_id, c.name, t.name,
         case when k.used_at is not null then 'used' when k.expires_at <= now() or t.revoked_at is not null then 'expired' else 'open' end,
         exists (select 1 from memberships m where m.company_id = t.company_id and m.user_id = app_uid())
  from terminal_codes k join terminals t on t.id = k.terminal_id join companies c on c.id = t.company_id
  where k.code_hash = p_code_hash and app_uid() is not null;
$$;

create function terminal_redeem(p_code_hash text, p_action text) returns table(result text, company_id uuid, terminal_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
declare k terminal_codes; t terminals;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  if p_action not in ('start', 'stop') then raise exception 'Aktion ungültig' using errcode = '23514'; end if;
  select * into k from terminal_codes where code_hash = p_code_hash for update;
  if not found then return query select 'unknown'::text, null::uuid, null::uuid; return; end if;
  select * into t from terminals where id = k.terminal_id;
  if t.revoked_at is not null or k.expires_at <= now() then return query select 'expired'::text, null::uuid, null::uuid; return; end if;
  if k.used_at is not null then return query select 'used'::text, null::uuid, null::uuid; return; end if;
  if not exists (select 1 from memberships m where m.company_id = t.company_id and m.user_id = app_uid()) then
    return query select 'not_member'::text, null::uuid, null::uuid; return;
  end if;
  update terminal_codes set used_at = now(), used_by = app_uid(), action = p_action where code_hash = p_code_hash;
  return query select 'ok'::text, t.company_id, t.id;
end $$;

revoke all on function terminal_pair(text, text), terminal_by_device(text), terminal_new_code(text, text, int), terminal_code_status(text, text), terminal_peek(text), terminal_redeem(text, text) from public;
grant execute on function terminal_pair(text, text), terminal_by_device(text), terminal_new_code(text, text, int), terminal_code_status(text, text), terminal_peek(text), terminal_redeem(text, text) to stundling_app;
