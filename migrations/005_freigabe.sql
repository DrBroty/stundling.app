-- 0.0.3.0 Freigabe von Zeiten. Ein freigegebener Monat ist gesperrt (auch in der Datenbank).

create table month_approvals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  approved_by uuid references users(id) on delete set null,
  approved_at timestamptz not null default now(),
  revoked_by uuid references users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text check (revoke_reason is null or (length(btrim(revoke_reason)) >= 3 and length(revoke_reason) <= 500)),
  check ((revoked_at is null) = (revoke_reason is null))
);
-- Pro Person und Monat höchstens eine gültige Freigabe; aufgehobene bleiben als Verlauf stehen.
create unique index month_approvals_active on month_approvals(company_id, user_id, month) where revoked_at is null;
create index month_approvals_company_idx on month_approvals(company_id, month);

grant select, insert on month_approvals to stundling_app;
grant update (revoked_by, revoked_at, revoke_reason) on month_approvals to stundling_app;

alter table month_approvals enable row level security;

create policy month_approvals_select on month_approvals for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
-- Nur Leitung/Inhaber; die eigene Zeit gibt nur der Inhaber frei (Vier-Augen-Prinzip für Leitung)
create policy month_approvals_insert on month_approvals for insert with check (
  company_id in (select app_managed_company_ids()) and app_is_member(company_id, user_id)
  and approved_by = app_uid() and revoked_at is null
  and (user_id <> app_uid() or app_role_in(company_id) = 'owner')
);
create policy month_approvals_update on month_approvals for update
  using (company_id in (select app_managed_company_ids()) and revoked_at is null)
  with check (company_id in (select app_managed_company_ids()) and revoked_by = app_uid());

-- Sperre: Einträge in freigegebenen Monaten lassen sich nicht anlegen, ändern oder stornieren.
create function work_entries_lock_check() returns trigger language plpgsql security definer set search_path = public, pg_temp as
$$
declare m text;
begin
  for m in
    select distinct to_char(t at time zone 'Europe/Berlin', 'YYYY-MM')
    from (select new.started_at as t union all select old.started_at where tg_op = 'UPDATE') x
  loop
    if exists (select 1 from month_approvals
               where company_id = new.company_id and user_id = new.user_id and month = m and revoked_at is null) then
      raise exception 'monat_freigegeben' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
revoke all on function work_entries_lock_check() from public;

create trigger work_entries_lock before insert or update on work_entries
  for each row execute function work_entries_lock_check();
