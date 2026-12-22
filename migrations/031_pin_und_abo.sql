-- Tablet-PIN: zweite Grenze über eine Stunde, die eine richtige PIN nicht zurücksetzt.
alter table terminals
  add column pin_hour_fails int not null default 0,
  add column pin_hour_start timestamptz;

create or replace function terminal_pin_login(p_device_hash text, p_pin_hash text)
returns table(result text, user_id uuid, company_id uuid, terminal_id uuid, user_name text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare t terminals; p member_pins; fresh boolean; hour_n int;
begin
  select * into t from terminals where device_hash = p_device_hash and revoked_at is null for update;
  if not found or not t.pin_enabled then return query select 'off'::text, null::uuid, null::uuid, null::uuid, null::text; return; end if;
  if t.pin_locked_until is not null and t.pin_locked_until > now() then
    return query select 'locked'::text, null::uuid, null::uuid, null::uuid, null::text; return;
  end if;
  select * into p from member_pins mp where mp.company_id = t.company_id and mp.pin_hash = p_pin_hash;
  if not found then
    fresh := t.pin_hour_start is null or t.pin_hour_start <= now() - interval '1 hour';
    hour_n := case when fresh then 1 else t.pin_hour_fails + 1 end;
    -- 5 Fehler am Stück: 15 Minuten Pause. 15 Fehler in einer Stunde: Pause bis zum Ende dieser Stunde, mindestens 15 Minuten.
    update terminals set
      pin_locked_until = case
        when hour_n >= 15 then greatest(t.pin_hour_start + interval '1 hour', now() + interval '15 minutes')
        when t.pin_fails + 1 >= 5 then now() + interval '15 minutes'
        else t.pin_locked_until end,
      pin_fails = case when t.pin_fails + 1 >= 5 or hour_n >= 15 then 0 else t.pin_fails + 1 end,
      pin_hour_fails = case when hour_n >= 15 then 0 else hour_n end,
      pin_hour_start = case when hour_n >= 15 then null when fresh then now() else t.pin_hour_start end
    where id = t.id;
    return query select 'wrong'::text, null::uuid, null::uuid, null::uuid, null::text; return;
  end if;
  update terminals set pin_fails = 0, pin_locked_until = null, last_seen_at = now() where id = t.id;
  return query select 'ok'::text, p.user_id, t.company_id, t.id, (select u.name from users u where u.id = p.user_id);
end $$;

-- Abo: das Ende eines alten Abos darf ein neueres, laufendes Abo nicht überschreiben.
create or replace function billing_apply(cid uuid, customer text, subscription text, st text, period timestamptz, amount int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if st not in ('trial', 'active', 'past_due', 'canceled') then raise exception 'Status ungültig' using errcode = '23514'; end if;
  update billing set stripe_customer_id = coalesce(customer, stripe_customer_id), stripe_subscription_id = subscription,
    status = st, period_end = period, synced_amount_cents = coalesce(amount, synced_amount_cents), updated_at = now()
  where company_id = cid
    and not (st = 'canceled' and status in ('active', 'past_due') and stripe_subscription_id is distinct from subscription);
end $$;
