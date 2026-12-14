-- Revisionssicheres Änderungsprotokoll: jeder Eintrag enthält den Hash des vorherigen (Kette je Firma).
-- Wird ein Eintrag verändert oder entfernt, passt die Kette nicht mehr und die Prüfung schlägt an.
alter table work_audit add column seq bigint generated always as identity;
alter table work_audit add column prev_hash text;
alter table work_audit add column hash text;

create function audit_hash(a work_audit, prev text) returns text language sql immutable as $$
  select encode(sha256(convert_to(
    coalesce(prev, '') || '|' || a.id::text || '|' || a.entry_id::text || '|' || a.company_id::text || '|' || a.user_id::text || '|' ||
    coalesce(a.actor_id::text, '') || '|' || a.action || '|' || a.reason || '|' || coalesce(a.before::text, '') || '|' ||
    coalesce(a.after::text, '') || '|' || a.created_at::text, 'UTF8')), 'hex') $$;

-- Bestehende Einträge verketten
do $$
declare r work_audit%rowtype; prev text; cur text; last_company uuid;
begin
  for r in select * from work_audit order by company_id, seq loop
    if last_company is distinct from r.company_id then prev := null; last_company := r.company_id; end if;
    cur := audit_hash(r, prev);
    update work_audit set prev_hash = coalesce(prev, ''), hash = cur where id = r.id;
    prev := cur;
  end loop;
end $$;

create function work_audit_chain() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare prev text;
begin
  perform pg_advisory_xact_lock(hashtext('audit:' || new.company_id::text));
  select hash into prev from work_audit where company_id = new.company_id order by seq desc limit 1;
  new.prev_hash := coalesce(prev, '');
  new.hash := audit_hash(new, prev);
  return new;
end $$;
create trigger work_audit_chain before insert on work_audit for each row execute function work_audit_chain();

alter table work_audit alter column prev_hash set not null;
alter table work_audit alter column hash set not null;

-- Prüfung der Kette (läuft mit den Rechten der aufrufenden Person; Leitung sieht alle Einträge ihrer Firma)
create function work_audit_verify(cid uuid) returns table(total bigint, broken bigint) language sql stable as $$
  with r as (
    select a, a.hash, a.prev_hash, lag(a.hash) over (order by a.seq) as p from work_audit a where a.company_id = cid
  )
  select count(*), count(*) filter (where prev_hash is distinct from coalesce(p, '') or hash is distinct from audit_hash(a, coalesce(p, ''))) from r $$;
revoke all on function work_audit_verify(uuid), audit_hash(work_audit, text) from public;
grant execute on function work_audit_verify(uuid), audit_hash(work_audit, text) to stundling_app;
