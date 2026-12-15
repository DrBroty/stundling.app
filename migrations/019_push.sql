-- Push-Benachrichtigungen (Web Push). Ohne VAPID-Schlüssel in der App passiert nichts.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text not null default '',
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on push_subscriptions(user_id);

create table push_prefs (
  user_id uuid primary key references users(id) on delete cascade,
  plan boolean not null default true,       -- Dienstplan veröffentlicht
  absence boolean not null default true,    -- Urlaub genehmigt/abgelehnt
  reminder boolean not null default true,   -- Stempeln vergessen
  staffing boolean not null default true    -- Unterbesetzung (Leitung)
);

-- Zustellungen, die schon verschickt wurden (verhindert Doppelte, auch bei zwei App-Instanzen)
create table push_log (
  key text primary key,
  created_at timestamptz not null default now()
);

grant select, delete on push_subscriptions to stundling_app;
grant select, insert, update on push_prefs to stundling_app;
alter table push_subscriptions enable row level security;
alter table push_prefs enable row level security;
alter table push_log enable row level security; -- kein Zugriff direkt, nur über Funktionen
create policy push_subscriptions_own on push_subscriptions for select using (user_id = app_uid());
create policy push_subscriptions_own_del on push_subscriptions for delete using (user_id = app_uid());
create policy push_prefs_own on push_prefs for all using (user_id = app_uid()) with check (user_id = app_uid());

-- Gerät anmelden: ein Endpunkt gehört genau einer Person (Wechsel des Kontos am selben Gerät)
create function push_register(p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions(user_id, endpoint, p256dh, auth, device) values (app_uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 120));
end $$;

-- Empfänger einer Mitteilung: nur Mitglieder der Firma, die die Art nicht abgeschaltet haben. Aufrufer muss selbst Mitglied sein.
create function push_targets(cid uuid, uids uuid[], category text)
returns table(user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.user_id, s.endpoint, s.p256dh, s.auth
  from push_subscriptions s
  join memberships m on m.user_id = s.user_id and m.company_id = cid
  left join push_prefs p on p.user_id = s.user_id
  where app_role_in(cid) is not null and s.user_id = any(uids)
    and coalesce(case category when 'plan' then p.plan when 'absence' then p.absence when 'reminder' then p.reminder when 'staffing' then p.staffing end, true);
$$;

create function push_drop(endpoints text[]) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from push_subscriptions where endpoint = any(endpoints);
$$;

-- Erinnerung „Stempeln vergessen“: Schicht hat vor 10 bis 60 Minuten begonnen, es gibt keine Zeit ab 60 Minuten vor Beginn, keine Abwesenheit.
-- Reserviert die Meldung (push_log) und liefert die Geräte. Nur für den App-Dienst.
create function push_claim_reminders() returns table(user_id uuid, shift_id uuid, starts_at timestamptz, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from push_log where created_at < now() - interval '14 days';
  return query
  with due as (
    select sh.id, sh.user_id as uid, sh.starts_at as st, sh.company_id from shifts sh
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

revoke all on function push_register(text, text, text, text), push_targets(uuid, uuid[], text), push_drop(text[]), push_claim_reminders() from public;
grant execute on function push_register(text, text, text, text), push_targets(uuid, uuid[], text), push_drop(text[]), push_claim_reminders() to stundling_app;
