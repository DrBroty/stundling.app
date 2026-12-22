import { addDays, daysBetween, localDay, weekday } from "./time";

export type EntryLike = {
  startedAt: Date;
  endedAt: Date | null;
  breakSeconds: number;
  breakStartedAt: Date | null;
};

/** Gearbeitete Sekunden ohne Pause. Laufende Einträge zählen bis `now`. */
export function netSeconds(e: EntryLike, now: Date): number {
  const end = e.endedAt ?? now;
  let br = e.breakSeconds;
  if (e.breakStartedAt) br += Math.max(0, (end.getTime() - e.breakStartedAt.getTime()) / 1000);
  return Math.max(0, Math.floor((end.getTime() - e.startedAt.getTime()) / 1000 - br));
}

/** `prepMinutes`: Verfügungszeit pro Woche (Vor-/Nachbereitung), zählt ohne Stempeln als gearbeitet (verteilt auf Tage mit Soll). */
/** `adjustments`: Buchungen auf dem Stundenkonto (Auszahlung, Korrektur, Jahresabschluss), Minuten mit Vorzeichen. */
export type Settings = { weeklyMinutes: number; balanceStartMinutes: number; startDay: string; /** Letzter Tag in der Firma (ausgeschieden): danach fällt kein Soll mehr an */ endDay?: string; prepMinutes?: number; adjustments?: { day: string; minutes: number }[] };

/** Soll-Minuten eines Tages: Wochenstunden / 5, Montag bis Freitag. Feiertage und Abwesenheit nimmt `overview` heraus. */
export function sollMinutes(day: string, weeklyMinutes: number): number {
  const w = weekday(day);
  return w >= 1 && w <= 5 ? Math.round(weeklyMinutes / 5) : 0;
}

/** `label`: Feiertag oder Abwesenheit an diesem Tag (dann kein Soll). */
export type DayRow = { day: string; sollMin: number; istMin: number; count: number; label?: string; /** davon Verfügungszeit */ prepMin?: number };

/** Festgehaltener Tag eines freigegebenen Monats: gilt statt der heutigen Einstellungen. */
export type FrozenDay = { day: string; soll: number; prep: number; label?: string };

export type MonthOverview = {
  days: DayRow[];
  sollMin: number;
  istMin: number;
  diffMin: number;
  /** Überstundenkonto am Ende des Monats (oder heute, wenn der Monat noch läuft) */
  balanceMin: number;
};

/**
 * Monatsübersicht und Überstundenkonto.
 * Ein Eintrag zählt an dem Tag, an dem er beginnt. Soll und Überstundenkonto zählen nur ab Startdatum und bis heute;
 * gearbeitete Zeit davor erscheint trotzdem im Monat (Ist).
 * `entries` müssen alle Einträge ab Startdatum und alle des Monats enthalten (ohne stornierte).
 */
export function overview(opts: {
  month: { first: string; last: string };
  entries: EntryLike[];
  settings: Settings;
  now: Date;
  tz?: string;
  /** Feiertage und Abwesenheiten: an diesen Tagen fällt kein Soll an (Tag → Beschriftung). */
  freeDays?: Map<string, string>;
  /** Tage aus freigegebenen Monaten */
  frozen?: Map<string, FrozenDay>;
}): MonthOverview {
  const { month, entries, settings, now } = opts;
  const free = opts.freeDays ?? new Map<string, string>();
  const today = localDay(now, opts.tz);
  const perDay = new Map<string, { sec: number; count: number }>();
  for (const e of entries) {
    const d = localDay(e.startedAt, opts.tz);
    const cur = perDay.get(d) ?? { sec: 0, count: 0 };
    cur.sec += netSeconds(e, now);
    cur.count += 1;
    perDay.set(d, cur);
  }
  const counted = (d: string) => d >= settings.startDay && d <= today && (!settings.endDay || d <= settings.endDay);
  const row = (d: string): DayRow => {
    const p = perDay.get(d);
    const fix = opts.frozen?.get(d);
    const label = fix ? fix.label : free.get(d);
    const soll = fix ? fix.soll : counted(d) && !free.has(d) ? sollMinutes(d, settings.weeklyMinutes) : 0;
    // Verfügungszeit nur an Tagen mit Soll (kein Feiertag, keine Abwesenheit)
    const prep = fix ? fix.prep : soll > 0 && settings.prepMinutes ? Math.round(settings.prepMinutes / 5) : 0;
    return {
      day: d,
      sollMin: soll,
      istMin: (p ? Math.round(p.sec / 60) : 0) + prep,
      count: p?.count ?? 0,
      ...(prep ? { prepMin: prep } : {}),
      ...(label ? { label } : {}),
    };
  };
  const days: DayRow[] = [];
  for (let d = month.first; d <= month.last; d = addDays(d, 1)) days.push(row(d));
  const sollMin = days.reduce((a, r) => a + r.sollMin, 0);
  const istMin = days.reduce((a, r) => a + r.istMin, 0);

  // Konto: alle Tage vom Startdatum bis Monatsende (höchstens heute)
  const until = month.last < today ? month.last : today;
  let balance = settings.balanceStartMinutes;
  for (const a of settings.adjustments ?? []) if (a.day <= until) balance += a.minutes;
  if (until >= settings.startDay) {
    const n = daysBetween(settings.startDay, until);
    for (let i = 0, d = settings.startDay; i <= n; i++, d = addDays(d, 1)) {
      const r = row(d);
      balance += r.istMin - r.sollMin;
    }
  }
  return { days, sollMin, istMin, diffMin: istMin - sollMin, balanceMin: balance };
}
