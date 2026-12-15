import { addDays, isoWeek, localDay, weekday, zonedToUtc } from "./time";

/** Ein beendeter Zeiteintrag (laufende Einträge zählen erst nach dem Stempeln „Aus“). */
export type Seg = { start: Date; end: Date; breakSeconds: number };
export type Severity = "verstoss" | "hinweis";
export type Finding = { day: string; rule: string; severity: Severity; text: string };

const H = 3600_000;
const fmtH = (ms: number) => `${(ms / H).toFixed(1).replace(".", ",")} Std`;
const fmtMin = (min: number) => `${Math.round(min)} Min`;

/** Alter in vollen Jahren an einem Tag. */
export function ageOn(birthday: string, day: string): number {
  const [by, bm, bd] = birthday.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

const netMs = (s: Seg) => Math.max(0, s.end.getTime() - s.start.getTime() - s.breakSeconds * 1000);

/**
 * Prüft Arbeitszeitgesetz (ArbZG) und, bei unter 18-Jährigen, Jugendarbeitsschutzgesetz (JArbSchG).
 * Das ist ein Hinweis-Werkzeug, keine Rechtsberatung: „verstoss“ = Grenze überschritten, „hinweis“ = bitte beachten.
 * Pausen: Lücken zwischen Einträgen am selben Tag zählen ab 15 Minuten als Pause.
 */
export function checkRules(opts: { segs: Seg[]; holidays: Map<string, string>; birthday?: string | null; from?: string; to?: string }): Finding[] {
  const segs = [...opts.segs].filter((s) => s.end > s.start).sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: Finding[] = [];
  const add = (day: string, rule: string, severity: Severity, text: string) => out.push({ day, rule, severity, text });
  const byDay = new Map<string, Seg[]>();
  for (const s of segs) {
    const d = localDay(s.start);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  const youth = (day: string) => !!opts.birthday && ageOn(opts.birthday, day) < 18;

  for (const [day, list] of byDay) {
    const young = youth(day);
    const work = list.reduce((a, s) => a + netMs(s), 0);
    let pause = list.reduce((a, s) => a + s.breakSeconds * 1000, 0);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].start.getTime() - list[i - 1].end.getTime();
      if (gap >= 15 * 60_000) pause += gap;
    }
    const maxDay = young ? 8 : 10;
    if (work > maxDay * H) add(day, "Tagesarbeitszeit", "verstoss", `${fmtH(work)} gearbeitet, erlaubt sind höchstens ${maxDay} Std${young ? " (Jugendliche)" : ""}.`);
    else if (!young && work > 8 * H) add(day, "Tagesarbeitszeit", "hinweis", `${fmtH(work)} gearbeitet. Mehr als 8 Std sind nur erlaubt, wenn der Durchschnitt innerhalb von 6 Monaten bei 8 Std liegt.`);
    const need = young ? (work > 6 * H ? 60 : work > 4.5 * H ? 30 : 0) : work > 9 * H ? 45 : work > 6 * H ? 30 : 0;
    if (need && pause < need * 60_000) add(day, "Pause", "verstoss", `${fmtMin(pause / 60_000)} Pause bei ${fmtH(work)} Arbeit, vorgeschrieben sind ${need} Min.`);
    const w = weekday(day);
    if (w === 0) add(day, "Sonntagsarbeit", "hinweis", `Arbeit am Sonntag${young ? " ist bei Jugendlichen nur in Ausnahmen erlaubt" : ": Ersatzruhetag innerhalb von 2 Wochen nötig"}.`);
    else if (opts.holidays.has(day)) add(day, "Feiertagsarbeit", "hinweis", `Arbeit am Feiertag (${opts.holidays.get(day)}): Ersatzruhetag innerhalb von 8 Wochen nötig.`);
    if (young) {
      if (w === 6) add(day, "Fünf-Tage-Woche", "hinweis", "Jugendliche sollen samstags nicht arbeiten (Ausnahmen je Branche).");
      const first = list[0].start, last = list[list.length - 1].end;
      const open = zonedToUtc(day, "06:00")!, close = zonedToUtc(day, "20:00")!;
      if (first < open || last > close) add(day, "Arbeitszeitfenster", "verstoss", "Jugendliche dürfen nur zwischen 6 und 20 Uhr arbeiten (Ausnahmen je Branche). Bitte prüfen.");
    }
  }

  // Ruhezeit: Abstand zwischen dem Ende eines Arbeitstags und dem Beginn des nächsten
  for (let i = 1; i < segs.length; i++) {
    const prev = segs[i - 1], cur = segs[i];
    const dPrev = localDay(prev.start), dCur = localDay(cur.start);
    if (dCur === dPrev) continue; // Lücken am selben Tag sind Pausen
    const rest = cur.start.getTime() - prev.end.getTime();
    const need = youth(dCur) ? 12 : 11;
    if (rest < need * H) add(dCur, "Ruhezeit", "verstoss", `Nur ${fmtH(rest)} Ruhe seit dem letzten Arbeitsende, vorgeschrieben sind ${need} Std.`);
  }

  // Jugendliche: 40 Stunden pro Woche
  const weeks = new Map<string, { ms: number; day: string }>();
  for (const [day, list] of byDay) {
    if (!youth(day)) continue;
    const key = `${day.slice(0, 4)}-${isoWeek(day)}-${addDays(day, -((weekday(day) + 6) % 7))}`;
    const cur = weeks.get(key) ?? { ms: 0, day };
    cur.ms += list.reduce((a, s) => a + netMs(s), 0);
    weeks.set(key, cur);
  }
  for (const { ms, day } of weeks.values()) if (ms > 40 * H) add(addDays(day, -((weekday(day) + 6) % 7)), "Wochenarbeitszeit", "verstoss", `${fmtH(ms)} in der Woche, Jugendliche dürfen höchstens 40 Std arbeiten.`);

  const lo = opts.from ?? "0000-00-00", hi = opts.to ?? "9999-99-99";
  return out.filter((f) => f.day >= lo && f.day <= hi).sort((a, b) => a.day.localeCompare(b.day) || a.rule.localeCompare(b.rule));
}

/** `sundayHolidayMin`: Minuten, die zugleich Sonntag und Feiertag sind (dort gilt nur der höhere Zuschlag). */
export type Surcharge = { nightMin: number; sundayMin: number; holidayMin: number; sundayHolidayMin: number };

/**
 * Stunden mit Zuschlags-Anspruch (tariflich oder vertraglich, Höhe regeln Sie selbst):
 * Nacht (23 bis 6 Uhr, § 2 ArbZG), Sonntag, Feiertag. Pausen werden anteilig abgezogen.
 */
export function surchargeMinutes(segs: Seg[], holidays: Map<string, string>): Surcharge {
  const res: Surcharge = { nightMin: 0, sundayMin: 0, holidayMin: 0, sundayHolidayMin: 0 };
  for (const s of segs) {
    const gross = s.end.getTime() - s.start.getTime();
    if (gross <= 0) continue;
    const ratio = netMs(s) / gross;
    const overlap = (a: Date, b: Date) => Math.max(0, Math.min(a.getTime() < s.end.getTime() ? b.getTime() : 0, s.end.getTime()) - Math.max(a.getTime(), s.start.getTime()));
    for (let day = addDays(localDay(s.start), 0); day <= localDay(new Date(s.end.getTime() - 1)); day = addDays(day, 1)) {
      const d0 = zonedToUtc(day, "00:00")!, d1 = zonedToUtc(addDays(day, 1), "00:00")!;
      const dayMs = overlap(d0, d1);
      const night = overlap(d0, zonedToUtc(day, "06:00")!) + overlap(zonedToUtc(day, "23:00")!, d1);
      res.nightMin += (night * ratio) / 60_000;
      if (weekday(day) === 0) res.sundayMin += (dayMs * ratio) / 60_000;
      if (holidays.has(day)) res.holidayMin += (dayMs * ratio) / 60_000;
      if (weekday(day) === 0 && holidays.has(day)) res.sundayHolidayMin += (dayMs * ratio) / 60_000;
    }
  }
  return { nightMin: Math.round(res.nightMin), sundayMin: Math.round(res.sundayMin), holidayMin: Math.round(res.holidayMin), sundayHolidayMin: Math.round(res.sundayHolidayMin) };
}
