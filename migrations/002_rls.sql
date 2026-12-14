-- Mandantentrennung per Row-Level-Security.
-- Die App verbindet sich als Rolle stundling_app (kein Eigentümer, kein Superuser).
-- Der Eigentümer (Migrationsrolle) umgeht RLS und besitzt die SECURITY-DEFINER-Funktionen.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'stundling_app') then
    create role stundling_app nologin nosuperuser nobypassrls;
  end if;
end $$;

-- Kontext: wer fragt? Wird pro Transaktion mit set_config('app.user_id', ..., true) gesetzt.
create function app_uid() returns uuid language sql stable as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function app_email() returns text language sql stable security definer set search_path = public, pg_temp as
$$ select email from users where id = app_uid() $$;

create function app_role_in(cid uuid) returns member_role language sql stable security definer set search_path = public, pg_temp as
$$ select role from memberships where company_id = cid and user_id = app_uid() $$;

create function app_company_ids() returns setof uuid language sql stable security definer set search_path = public, pg_temp as
$$ select company_id from memberships where user_id = app_uid() $$;

create function app_managed_company_ids() returns setof uuid language sql stable security definer set search_path = public, pg_temp as
$$ select company_id from memberships where user_id = app_uid() and role in ('owner','manager') $$;

-- Personen, die ich sehen darf: ich selbst + alle Mitglieder von Firmen, die ich leite.
create function app_visible_user_ids() returns setof uuid language sql stable security definer set search_path = public, pg_temp as
$$ select app_uid() where app_uid() is not null
   union select user_id from memberships where company_id in (select app_managed_company_ids()) $$;

create function company_has_members(cid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from memberships where company_id = cid) $$;

create function invite_valid_for(cid uuid, r member_role) returns boolean language sql stable security definer set search_path = public, pg_temp as
$$ select exists(select 1 from invitations
   where company_id = cid and role = r and accepted_at is null and expires_at > now() and email = app_email()) $$;

-- Funktionen für Vorgänge ohne Benutzerkontext (Anmeldung, Einladungslink)
create function auth_user_by_email(e text) returns table(id uuid, password_hash text)
  language sql stable security definer set search_path = public, pg_temp as
$$ select id, password_hash from users where email = e $$;

create function auth_session_user(h text) returns table(id uuid, email text, name text)
  language sql stable security definer set search_path = public, pg_temp as
$$ select u.id, u.email, u.name from sessions s join users u on u.id = s.user_id
   where s.token_hash = h and s.expires_at > now() $$;

create function auth_passkey(cred text) returns table(user_id uuid, public_key bytea, counter bigint, transports text[])
  language sql stable security definer set search_path = public, pg_temp as
$$ select user_id, public_key, counter, transports from passkeys where id = cred $$;

create function invitation_by_token(h text)
  returns table(id uuid, company_id uuid, company_name text, email text, role member_role, user_exists boolean)
  language sql stable security definer set search_path = public, pg_temp as
$$ select i.id, i.company_id, c.name, i.email, i.role, exists(select 1 from users u where u.email = i.email)
   from invitations i join companies c on c.id = i.company_id
   where i.token_hash = h and i.accepted_at is null and i.expires_at > now() $$;

revoke all on function app_email(), app_role_in(uuid), app_company_ids(), app_managed_company_ids(),
  app_visible_user_ids(), company_has_members(uuid), invite_valid_for(uuid, member_role),
  auth_user_by_email(text), auth_session_user(text), auth_passkey(text), invitation_by_token(text) from public;
grant execute on function app_uid(), app_email(), app_role_in(uuid), app_company_ids(), app_managed_company_ids(),
  app_visible_user_ids(), company_has_members(uuid), invite_valid_for(uuid, member_role),
  auth_user_by_email(text), auth_session_user(text), auth_passkey(text), invitation_by_token(text) to stundling_app;

-- Rechte der App-Rolle
grant usage on schema public to stundling_app;
grant select, insert, update, delete on users, sessions, passkeys, webauthn_challenges,
  companies, memberships, invitations to stundling_app;

alter table users enable row level security;
alter table passkeys enable row level security;
alter table companies enable row level security;
alter table memberships enable row level security;
alter table invitations enable row level security;

-- users
create policy users_select on users for select using (id in (select app_visible_user_ids()));
create policy users_insert on users for insert with check (true);
create policy users_update on users for update using (id = app_uid()) with check (id = app_uid());

-- passkeys: nur die eigenen
create policy passkeys_all on passkeys for all using (user_id = app_uid()) with check (user_id = app_uid());

-- companies
create policy companies_select on companies for select using (id in (select app_company_ids()));
create policy companies_insert on companies for insert with check (app_uid() is not null);
create policy companies_update on companies for update using (app_role_in(id) = 'owner') with check (app_role_in(id) = 'owner');
create policy companies_delete on companies for delete using (app_role_in(id) = 'owner');

-- memberships: Mitarbeiter sehen nur sich selbst, Leitung/Inhaber alle ihrer Firma
create policy memberships_select on memberships for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
create policy memberships_insert on memberships for insert with check (
  -- Gründer einer neuen Firma
  (user_id = app_uid() and role = 'owner' and not company_has_members(company_id))
  -- Annahme einer gültigen Einladung für die eigene E-Mail
  or (user_id = app_uid() and invite_valid_for(company_id, role))
);
create policy memberships_update on memberships for update
  using (app_role_in(company_id) = 'owner') with check (app_role_in(company_id) = 'owner');
create policy memberships_delete on memberships for delete using (
  user_id = app_uid()
  or app_role_in(company_id) = 'owner'
  or (app_role_in(company_id) = 'manager' and role = 'employee')
);

-- invitations
create policy invitations_select on invitations for select
  using (company_id in (select app_managed_company_ids()) or email = app_email());
create policy invitations_insert on invitations for insert with check (
  (app_role_in(company_id) = 'owner' and role in ('manager','employee'))
  or (app_role_in(company_id) = 'manager' and role = 'employee')
);
create policy invitations_update on invitations for update
  using (email = app_email()) with check (email = app_email());
create policy invitations_delete on invitations for delete using (
  (app_role_in(company_id) = 'owner') or (app_role_in(company_id) = 'manager' and role = 'employee')
);
