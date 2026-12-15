-- PIN-Stempeln am Tablet (für Leute ohne Smartphone). Je Terminal einschaltbar, standardmäßig aus.
-- Die PIN ist sechsstellig und wird vom System vergeben; gespeichert wird nur ein HMAC (nie lesbar für die App).
create table member_pins (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  pin_hash text not null,
  set_at timestamptz not null default now(),
  set_by uuid references users(id) on delete set null,
  primary key (company_id, user_id),
  unique (company_id, pin_hash)
);
alter table member_pins enable row level security;
grant select (company_id, user_id, set_at, set_by) on member_pins to stundling_app;
create policy member_pins_select on member_pins for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));

alter table terminals
  add column pin_enabled boolean not null default false,
  add column pin_fails int not null default 0,
  add column pin_locked_until timestamptz;
grant select (pin_enabled, pin_locked_until) on terminals to stundling_app;
grant update (pin_enabled) on terminals to stundling_app;

-- PIN setzen oder löschen: die Person selbst oder Leitung/Inhaber. 23505 = PIN schon vergeben (neu würfeln).
create function pin_set(p_company uuid, p_user uuid, p_hash text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  if not exists (select 1 from memberships where company_id = p_company and user_id = p_user) then
    raise exception 'Person gehört nicht zur Firma' using errcode = '23514';
  end if;
  if not (p_user = app_uid() or p_company in (select app_managed_company_ids())) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if p_hash is null then
    delete from member_pins where company_id = p_company and user_id = p_user;
  else
    insert into member_pins(company_id, user_id, pin_hash, set_by) values (p_company, p_user, p_hash, app_uid())
    on conflict (company_id, user_id) do update set pin_hash = excluded.pin_hash, set_at = now(), set_by = excluded.set_by;
  end if;
end $$;

-- Tablet: ist PIN-Stempeln eingeschaltet?
create function terminal_pin_enabled(p_device_hash text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select pin_enabled from terminals where device_hash = p_device_hash and revoked_at is null), false);
$$;

-- Tablet: PIN prüfen. Nach 5 Fehlversuchen ist das Terminal 15 Minuten für PINs gesperrt (gilt für alle, auch für richtige PINs).
create function terminal_pin_login(p_device_hash text, p_pin_hash text)
returns table(result text, user_id uuid, company_id uuid, terminal_id uuid, user_name text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare t terminals; p member_pins;
begin
  select * into t from terminals where device_hash = p_device_hash and revoked_at is null for update;
  if not found or not t.pin_enabled then return query select 'off'::text, null::uuid, null::uuid, null::uuid, null::text; return; end if;
  if t.pin_locked_until is not null and t.pin_locked_until > now() then
    return query select 'locked'::text, null::uuid, null::uuid, null::uuid, null::text; return;
  end if;
  select * into p from member_pins mp where mp.company_id = t.company_id and mp.pin_hash = p_pin_hash;
  if not found then
    update terminals set
      pin_locked_until = case when pin_fails + 1 >= 5 then now() + interval '15 minutes' else pin_locked_until end,
      pin_fails = case when pin_fails + 1 >= 5 then 0 else pin_fails + 1 end
    where id = t.id;
    return query select 'wrong'::text, null::uuid, null::uuid, null::uuid, null::text; return;
  end if;
  update terminals set pin_fails = 0, pin_locked_until = null, last_seen_at = now() where id = t.id;
  return query select 'ok'::text, p.user_id, t.company_id, t.id, (select u.name from users u where u.id = p.user_id);
end $$;

revoke all on function pin_set(uuid, uuid, text), terminal_pin_enabled(text), terminal_pin_login(text, text) from public;
grant execute on function pin_set(uuid, uuid, text), terminal_pin_enabled(text), terminal_pin_login(text, text) to stundling_app;
