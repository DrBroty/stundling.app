-- Persönliche Daten (gehören der Person, sichtbar für Leitung/Inhaber ihrer Firmen) und Vertragsdaten je Firma.
alter table users
  add column street text not null default '' check (length(street) <= 120),
  add column zip text not null default '' check (length(zip) <= 10),
  add column city text not null default '' check (length(city) <= 80),
  add column phone text not null default '' check (length(phone) <= 40),
  add column birthday date check (birthday is null or (birthday >= date '1900-01-01' and birthday <= current_date));

alter table member_settings
  add column personnel_no text not null default '' check (length(personnel_no) <= 40),
  add column job_title text not null default '' check (length(job_title) <= 80),
  add column entry_date date;
