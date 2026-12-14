-- Abo/Bezahlung (Stripe). Ohne gesetzte Stripe-Schlüssel in der App passiert nichts: die Tabelle ist dann nur Information.
create table billing (
  company_id uuid primary key references companies(id) on delete cascade,
  -- 30 Tage Testphase ab Anlage (für bestehende Firmen ab dieser Migration)
  trial_ends_at timestamptz not null default now() + interval '30 days',
  status text not null default 'trial' check (status in ('trial', 'active', 'past_due', 'canceled')),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  period_end timestamptz,
  synced_amount_cents int,
  updated_at timestamptz not null default now()
);
insert into billing(company_id) select id from companies;

create function billing_new_company() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into billing(company_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger billing_new_company after insert on companies for each row execute function billing_new_company();

-- Direkter Zugriff nur für den Inhaber (lesen); Schreiben nur über die Funktionen unten
grant select on billing to stundling_app;
alter table billing enable row level security;
create policy billing_owner_select on billing for select using (app_role_in(company_id) = 'owner');

-- Status für alle Mitglieder (die App sperrt nach Ablauf der Testphase); Plätze = Mitglieder der Firma
create function billing_status(cid uuid)
returns table(status text, trial_ends_at timestamptz, period_end timestamptz, seats int, synced_amount_cents int, has_customer boolean, has_subscription boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.status, b.trial_ends_at, b.period_end,
         (select count(*)::int from memberships m where m.company_id = b.company_id),
         b.synced_amount_cents, b.stripe_customer_id is not null, b.stripe_subscription_id is not null
  from billing b where b.company_id = cid and cid in (select app_company_ids());
$$;

create function billing_set_customer(cid uuid, customer text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app_role_in(cid) is distinct from 'owner' then
    raise exception 'Nur der Inhaber' using errcode = '42501';
  end if;
  update billing set stripe_customer_id = customer, updated_at = now() where company_id = cid and stripe_customer_id is null;
end $$;

-- Aufruf nur durch den Webhook (Signatur wird in der App geprüft)
create function billing_company_by_customer(customer text) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select company_id from billing where stripe_customer_id = customer;
$$;

create function billing_apply(cid uuid, customer text, subscription text, st text, period timestamptz, amount int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if st not in ('trial', 'active', 'past_due', 'canceled') then raise exception 'Status ungültig' using errcode = '23514'; end if;
  update billing set stripe_customer_id = coalesce(customer, stripe_customer_id), stripe_subscription_id = subscription,
    status = st, period_end = period, synced_amount_cents = coalesce(amount, synced_amount_cents), updated_at = now()
  where company_id = cid;
end $$;

revoke all on function billing_set_customer(uuid, text), billing_company_by_customer(text), billing_apply(uuid, text, text, text, timestamptz, int), billing_status(uuid) from public;
grant execute on function billing_set_customer(uuid, text), billing_company_by_customer(text), billing_apply(uuid, text, text, text, timestamptz, int), billing_status(uuid) to stundling_app;
