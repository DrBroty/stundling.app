-- Firmenkonto: Anschrift, Bundesland (für Feiertage), Telefon; Adresse je Standort.
alter table companies
  add column street text not null default '' check (length(street) <= 120),
  add column zip text not null default '' check (length(zip) <= 10),
  add column city text not null default '' check (length(city) <= 80),
  add column phone text not null default '' check (length(phone) <= 40),
  add column state text not null default ''
    check (state in ('', 'BW','BY','BE','BB','HB','HH','HE','MV','NI','NW','RP','SL','SN','ST','SH','TH'));

alter table locations add column address text not null default '' check (length(address) <= 200);
