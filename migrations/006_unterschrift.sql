-- 0.0.3.1 Unterschrift auf dem Monatsnachweis. Nur anhängen, nie ändern oder löschen.
-- entries_hash bindet die Unterschrift an den Stand der Einträge: Wer danach etwas ändert, macht sie ungültig.

create table month_signatures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  signer_id uuid references users(id) on delete set null,
  signer_role text not null check (signer_role in ('employee','lead')),
  entries_hash text not null check (length(entries_hash) = 64),
  strokes jsonb not null check (jsonb_typeof(strokes) = 'array' and jsonb_array_length(strokes) between 1 and 30 and pg_column_size(strokes) <= 60000),
  signed_at timestamptz not null default now()
);
create unique index month_signatures_once on month_signatures(company_id, user_id, month, signer_role, entries_hash);
create index month_signatures_lookup on month_signatures(company_id, user_id, month);

grant select, insert on month_signatures to stundling_app;
alter table month_signatures enable row level security;

create policy month_signatures_select on month_signatures for select
  using (user_id = app_uid() or company_id in (select app_managed_company_ids()));
-- Mitarbeiter unterschreibt den eigenen Monat; Leitung die der anderen (die eigene nur der Inhaber)
create policy month_signatures_insert on month_signatures for insert with check (
  signer_id = app_uid() and app_is_member(company_id, user_id) and (
    (signer_role = 'employee' and user_id = app_uid())
    or (signer_role = 'lead' and company_id in (select app_managed_company_ids())
        and (user_id <> app_uid() or app_role_in(company_id) = 'owner'))
  )
);
