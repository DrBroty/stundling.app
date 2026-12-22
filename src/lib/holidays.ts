import { addDays, weekday } from "./time";

/** Ostersonntag (Gauß, gregorianisch) als Tag „YYYY-MM-DD“. */
export function easter(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const NONE: ReadonlySet<string> = new Set();

/** Tage, die der Betrieb zusätzlich als frei wählen kann. `hint`: wo sie gesetzlich gelten. */
export const EXTRA_DAYS: { key: string; label: string; hint: string }[] = [
  { key: "mariae_himmelfahrt", label: "Mariä Himmelfahrt (15.8.)", hint: "Bayern, nur in überwiegend katholischen Gemeinden" },
  { key: "friedensfest", label: "Augsburger Friedensfest (8.8.)", hint: "nur Stadt Augsburg" },
  { key: "fronleichnam_regional", label: "Fronleichnam", hint: "Sachsen und Thüringen, nur in bestimmten Gemeinden" },
  { key: "heiligabend", label: "Heiligabend (24.12.)", hint: "kein gesetzlicher Feiertag, betrieblich frei" },
  { key: "silvester", label: "Silvester (31.12.)", hint: "kein gesetzlicher Feiertag, betrieblich frei" },
];

const has = (list: string, state: string) => list.split(" ").includes(state);

/**
 * Gesetzliche Feiertage eines Bundeslands (Kürzel wie „BE“) in einem Jahr, Tag → Name.
 * Ohne Bundesland (leer) gelten nur die bundesweiten Feiertage.
 * Regionale und betriebliche Tage (Mariä Himmelfahrt in Bayern, Augsburger Friedensfest, Fronleichnam in Teilen von Sachsen/Thüringen,
 * Heiligabend, Silvester) kommen nur dazu, wenn sie in `extras` stehen (Auswahl des Betriebs, siehe EXTRA_DAYS).
 */
export function holidays(year: number, state: string, extras: ReadonlySet<string> = NONE): Map<string, string> {
  const y = String(year);
  const e = easter(year);
  const out = new Map<string, string>([
    [`${y}-01-01`, "Neujahr"],
    [addDays(e, -2), "Karfreitag"],
    [addDays(e, 1), "Ostermontag"],
    [`${y}-05-01`, "Tag der Arbeit"],
    [addDays(e, 39), "Christi Himmelfahrt"],
    [addDays(e, 50), "Pfingstmontag"],
    [`${y}-10-03`, "Tag der Deutschen Einheit"],
    [`${y}-12-25`, "1. Weihnachtstag"],
    [`${y}-12-26`, "2. Weihnachtstag"],
  ]);
  if (state === "BB") {
    out.set(e, "Ostersonntag");
    out.set(addDays(e, 49), "Pfingstsonntag");
  }
  if (has("BW BY ST", state)) out.set(`${y}-01-06`, "Heilige Drei Könige");
  if (state === "BE" || (state === "MV" && year >= 2023)) out.set(`${y}-03-08`, "Internationaler Frauentag");
  if (has("BW BY HE NW RP SL", state)) out.set(addDays(e, 60), "Fronleichnam");
  if (state === "SL") out.set(`${y}-08-15`, "Mariä Himmelfahrt");
  if (state === "TH" && year >= 2019) out.set(`${y}-09-20`, "Weltkindertag");
  if (has("BB HB HH MV NI SN ST SH TH", state)) out.set(`${y}-10-31`, "Reformationstag");
  if (has("BW BY NW RP SL", state)) out.set(`${y}-11-01`, "Allerheiligen");
  if (state === "SN") out.set(bussUndBettag(year), "Buß- und Bettag");
  if (extras.has("mariae_himmelfahrt")) out.set(`${y}-08-15`, "Mariä Himmelfahrt");
  if (extras.has("friedensfest")) out.set(`${y}-08-08`, "Augsburger Friedensfest");
  if (extras.has("fronleichnam_regional")) out.set(addDays(e, 60), "Fronleichnam");
  if (extras.has("heiligabend")) out.set(`${y}-12-24`, "Heiligabend");
  if (extras.has("silvester")) out.set(`${y}-12-31`, "Silvester");
  return out;
}

/** Mittwoch vor dem 23. November. */
function bussUndBettag(year: number): string {
  let d = `${year}-11-22`;
  while (weekday(d) !== 3) d = addDays(d, -1);
  return d;
}

/** Feiertage aller Jahre zwischen zwei Tagen. */
export function holidaysBetween(from: string, to: string, state: string, extras: ReadonlySet<string> = NONE): Map<string, string> {
  const out = new Map<string, string>();
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) for (const [d, n] of holidays(y, state, extras)) out.set(d, n);
  return out;
}

/** Arbeitstage (Mo–Fr ohne Feiertage) von … bis … einschließlich. */
export function workdays(from: string, to: string, state: string, extras: ReadonlySet<string> = NONE): number {
  const hol = holidaysBetween(from, to, state, extras);
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const w = weekday(d);
    if (w >= 1 && w <= 5 && !hol.has(d)) n++;
  }
  return n;
}
