import { netSeconds, type EntryLike } from "./calc";
import { fmtTime } from "./time";

/** Zeitraum eines Tages: `from` = 0 Uhr, `to` = 0 Uhr am nächsten Tag. */
export type DaySpan = { from: Date; to: Date };

/** Uhrzeit als Stunde (0 bis 24) auf dem Zeitstrahl. Was gestern begann, liegt bei 0, was morgen endet, bei 24. */
export function hourOn(d: Date, day: DaySpan): number {
  if (d <= day.from) return 0;
  if (d >= day.to) return 24;
  const t = fmtTime(d);
  return Number(t.slice(0, 2)) + Number(t.slice(3)) / 60;
}

/** Ausschnitt des Zeitstrahls: so breit, dass alles hineinpasst, mindestens 8 bis 18 Uhr. */
export function axis(hours: number[]): { start: number; end: number; ticks: number[] } {
  const lo = Math.min(8, ...hours), hi = Math.max(18, ...hours);
  const step = hi - lo > 14 ? 3 : 2;
  const start = Math.floor(lo / step) * step, end = Math.min(24, Math.ceil(hi / step) * step);
  return { start, end, ticks: Array.from({ length: (end - start) / step + 1 }, (_, i) => start + i * step) };
}

/** Anteil (0 bis 1) eines Zeitraums, der auf den Tag fällt. */
export function shareOf(a: Date, b: Date, day: DaySpan): number {
  const all = b.getTime() - a.getTime();
  if (all <= 0) return 0;
  return Math.max(0, Math.min(b.getTime(), day.to.getTime()) - Math.max(a.getTime(), day.from.getTime())) / all;
}

/** Netto-Sekunden eines Eintrags, die auf den Tag fallen (Pausen anteilig). */
export const netOn = (e: EntryLike & { startedAt: Date; endedAt: Date | null }, now: Date, day: DaySpan) =>
  netSeconds(e, now) * shareOf(e.startedAt, e.endedAt ?? now, day);

/** Gehört die Stempelung zu dieser Schicht? Ja, wenn sie sich zeitlich überschneiden. */
export const coversShift = (e: { startedAt: Date; endedAt: Date | null }, s: { startsAt: Date; endsAt: Date }) =>
  e.startedAt < s.endsAt && (e.endedAt === null || e.endedAt > s.startsAt);
