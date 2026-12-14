-- Schichtmodelle: Wechselmuster aus Schichtvorlagen (z. B. Früh, Früh, Spät, Spät, frei, frei, frei).
create table shift_patterns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  length int not null check (length between 1 and 56),
  created_at timestamptz not null default now(),
  unique (company_id, name)
);

create table shift_pattern_days (
  pattern_id uuid not null references shift_patterns(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  idx int not null check (idx between 0 and 55),
  -- null = frei; restrict: eine benutzte Vorlage lässt sich nicht löschen
  template_id uuid references shift_templates(id) on delete restrict,
  primary key (pattern_id, idx)
);
create index shift_pattern_days_template_idx on shift_pattern_days(template_id);

create function shift_pattern_days_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from shift_patterns where id = new.pattern_id and company_id = new.company_id and new.idx < length) then
    raise exception 'Muster passt nicht zur Firma oder Länge' using errcode = '23514';
  end if;
  if new.template_id is not null and not exists (select 1 from shift_templates where id = new.template_id and company_id = new.company_id) then
    raise exception 'Vorlage gehört nicht zur Firma' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger shift_pattern_days_check before insert or update on shift_pattern_days for each row execute function shift_pattern_days_check();

grant select, insert, update, delete on shift_patterns, shift_pattern_days to stundling_app;
alter table shift_patterns enable row level security;
alter table shift_pattern_days enable row level security;
create policy shift_patterns_all on shift_patterns for all
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()));
create policy shift_pattern_days_all on shift_pattern_days for all
  using (company_id in (select app_managed_company_ids()))
  with check (company_id in (select app_managed_company_ids()));
