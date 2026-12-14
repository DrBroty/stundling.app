-- 0.0.3.2 Stempeluhr absichern: Herkunft der Zeit festhalten. Nur hinzufügen.
alter table work_entries
  add column device_id text check (device_id is null or length(device_id) <= 64),
  add column offline boolean not null default false,
  add column time_flag text check (time_flag in ('unsicher'));

grant update (offline, time_flag) on work_entries to stundling_app;

-- Letzter Kontakt des Geräts mit dem Server: Offline-Zeiten dürfen nicht davor liegen.
create table stamp_sync (
  user_id uuid primary key references users(id) on delete cascade,
  last_sync_at timestamptz not null
);
grant select, insert, update on stamp_sync to stundling_app;
alter table stamp_sync enable row level security;
create policy stamp_sync_select on stamp_sync for select using (user_id = app_uid());
create policy stamp_sync_insert on stamp_sync for insert with check (user_id = app_uid());
create policy stamp_sync_update on stamp_sync for update using (user_id = app_uid()) with check (user_id = app_uid());
