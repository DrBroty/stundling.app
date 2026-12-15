-- Geofence für die Tablet-Stempeluhr: Das Handy schickt beim Einlösen seine Position, der Server vergleicht sie mit dem
-- Terminal und speichert KEINE Koordinaten der Mitarbeiter. Modus: aus, Hinweis (Eintrag wird markiert) oder Pflicht.
alter table terminals
  add column geo_mode text not null default 'off' check (geo_mode in ('off', 'hinweis', 'pflicht')),
  add column geo_lat double precision check (geo_lat between -90 and 90),
  add column geo_lng double precision check (geo_lng between -180 and 180),
  add column geo_radius_m int not null default 150 check (geo_radius_m between 20 and 2000),
  add constraint terminals_geo_set check (geo_mode = 'off' or (geo_lat is not null and geo_lng is not null));
grant select (geo_mode, geo_lat, geo_lng, geo_radius_m) on terminals to stundling_app;
grant update (geo_mode, geo_lat, geo_lng, geo_radius_m) on terminals to stundling_app;

-- Handy: Welcher Modus gilt für diesen Code? (nur für Mitglieder der Firma)
create function terminal_geo_mode(p_code_hash text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select t.geo_mode
  from terminal_codes k join terminals t on t.id = k.terminal_id
  where k.code_hash = p_code_hash and app_uid() is not null
    and exists (select 1 from memberships m where m.company_id = t.company_id and m.user_id = app_uid());
$$;

-- Einlösen mit Positionsprüfung. Bei "Pflicht" und falschem oder fehlendem Ort wird der Code NICHT verbraucht.
-- Toleranz: die vom Gerät gemeldete Genauigkeit (höchstens 200 m) wird vom Abstand abgezogen.
create function terminal_redeem_geo(p_code_hash text, p_action text, p_lat double precision, p_lng double precision, p_acc double precision)
returns table(result text, company_id uuid, terminal_id uuid, geo text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare tt terminals; g text := 'off'; d double precision;
begin
  if app_uid() is null then raise exception 'Nicht angemeldet' using errcode = '42501'; end if;
  select t.* into tt from terminal_codes k join terminals t on t.id = k.terminal_id where k.code_hash = p_code_hash;
  if found and tt.geo_mode <> 'off' and tt.geo_lat is not null
     and exists (select 1 from memberships m where m.company_id = tt.company_id and m.user_id = app_uid()) then
    if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      g := 'unknown';
    else
      d := 2 * 6371000 * asin(least(1, sqrt(
            power(sin(radians(p_lat - tt.geo_lat) / 2), 2)
            + cos(radians(tt.geo_lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - tt.geo_lng) / 2), 2))));
      g := case when d - least(greatest(coalesce(p_acc, 0), 0), 200) <= tt.geo_radius_m then 'inside' else 'outside' end;
    end if;
    if tt.geo_mode = 'pflicht' and g <> 'inside' then
      return query select case when g = 'unknown' then 'no_position' else 'outside' end, null::uuid, null::uuid, g;
      return;
    end if;
  end if;
  return query select r.result, r.company_id, r.terminal_id, g from terminal_redeem(p_code_hash, p_action) r;
end $$;

revoke all on function terminal_geo_mode(text), terminal_redeem_geo(text, text, double precision, double precision, double precision) from public;
grant execute on function terminal_geo_mode(text), terminal_redeem_geo(text, text, double precision, double precision, double precision) to stundling_app;
