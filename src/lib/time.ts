/** Zeitzonen-Helfer. Alle Zeiten liegen als UTC in der Datenbank, angezeigt wird in dieser Zone. */
export const TZ = "Europe/Berlin";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(ms: number, tz: string) {
  const o: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Abweichung der Zone von UTC in ms zu diesem Zeitpunkt. */
function offset(ms: number, tz: string): number {
  const p = parts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-14" für diesen Zeitpunkt in der Zone. */
export function localDay(d: Date, tz = TZ): string {
  const p = parts(d.getTime(), tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Wandzeit in der Zone ("2026-03-29", "02:30") in UTC umrechnen. Null bei ungültiger Eingabe. */
export function zonedToUtc(day: string, time: string, tz = TZ): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !t) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], t[1], t[2]].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  if (new Date(guess).getUTCDate() !== d) return null; // z. B. 31.02.
  let ms = guess - offset(guess, tz);
  ms = guess - offset(ms, tz);
  return new Date(ms);
}

/** Beginn und Ende eines Zeitraums. Ende nicht nach dem Beginn = nächster Tag (Nachtschicht), gerechnet in Wandzeit (Zeitumstellung!). */
export function zonedSpan(day: string, start: string, end: string): { s: Date; e: Date } | null {
  const s = zonedToUtc(day, start);
  if (!s || !zonedToUtc(day, end)) return null;
  const e = zonedToUtc(end <= start ? addDays(day, 1) : day, end)!;
  return { s, e };
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Montag der Woche, in der `day` liegt */
export function mondayOf(day: string): string {
  const w = weekday(day);
  return addDays(day, w === 0 ? -6 : 1 - w);
}

/** ISO-Kalenderwoche (1–53) des Tages */
export function isoWeek(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** 0 = Sonntag … 6 = Samstag */
export function weekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  const f = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((f(b) - f(a)) / 86400_000);
}

/** "2026-12" → erster Tag, letzter Tag, Tage im Monat. Null bei ungültiger Eingabe. */
export function monthRange(month: string): { first: string; last: string; count: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const y = Number(m[1]);
  const count = new Date(Date.UTC(y, Number(m[2]), 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(count).padStart(2, "0")}`, count };
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const timeFmt = new Intl.DateTimeFormat("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
export const fmtTime = (d: Date) => timeFmt.format(d);
/** "14.12.2026" */
export const fmtDay = (day: string) => day.split("-").reverse().join(".");
export const WEEKDAY_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
export const MONTH_NAMES = ["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];

/** Minuten als "7:30 h", mit Vorzeichen optional. */
export function fmtMinutes(min: number, signed = false): string {
  const sign = min < 0 ? "−" : signed && min > 0 ? "+" : "";
  const a = Math.abs(Math.round(min));
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")} h`;
}
