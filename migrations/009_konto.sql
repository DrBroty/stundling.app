-- Nutzerkonto: Geräte-Liste, E-Mail-Wechsel mit Bestätigung.
-- Sitzungen bekommen Mandanten-/Personenschutz (RLS): man sieht und beendet nur die eigenen.
alter table sessions add column id uuid not null default gen_random_uuid();
alter table sessions add column device text not null default '';
create unique index sessions_id_idx on sessions(id);

alter table sessions enable row level security;
-- Anlegen passiert bei der Anmeldung, noch ohne Benutzerkontext.
create policy sessions_insert on sessions for insert with check (true);
create policy sessions_select on sessions for select using (user_id = app_uid());
create policy sessions_delete on sessions for delete using (user_id = app_uid());

-- Abmelden per Cookie (ohne Benutzerkontext): nur mit dem geheimen Token-Hash.
create function auth_delete_session(h text) returns void
  language sql security definer set search_path = public, pg_temp as
$$ delete from sessions where token_hash = h $$;
revoke all on function auth_delete_session(text) from public;
grant execute on function auth_delete_session(text) to stundling_app;

create table email_changes (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  new_email text not null check (new_email = lower(new_email)),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index email_changes_user_idx on email_changes(user_id);
grant select, insert, update, delete on email_changes to stundling_app;
alter table email_changes enable row level security;
create policy email_changes_own on email_changes for all using (user_id = app_uid()) with check (user_id = app_uid());

-- Passwort-Zurücksetzen ebenfalls nur für die eigene Person (Anfrage läuft über auth_*-Pfad ohne Kontext)
-- bleibt unverändert, siehe 003.
