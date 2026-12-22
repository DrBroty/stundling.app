-- Letzter Serverkontakt je Gerät (bisher je Person). Nur hinzufügen: stamp_sync bleibt als Rückfall für unbekannte Geräte.
create table stamp_sync_devices (
  user_id uuid not null references users(id) on delete cascade,
  device_id text not null check (length(device_id) between 1 and 64),
  last_sync_at timestamptz not null,
  primary key (user_id, device_id)
);
grant select, insert, update on stamp_sync_devices to stundling_app;
alter table stamp_sync_devices enable row level security;
create policy stamp_sync_devices_select on stamp_sync_devices for select using (user_id = app_uid());
create policy stamp_sync_devices_insert on stamp_sync_devices for insert with check (user_id = app_uid());
create policy stamp_sync_devices_update on stamp_sync_devices for update using (user_id = app_uid()) with check (user_id = app_uid());
