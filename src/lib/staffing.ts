import { addDays, weekday, zonedToUtc } from "./time";

/** Mindestbesetzung (Betreuungsschlüssel): „children“ Kinder, „ratio“ Kinder je Kraft, davon mindestens „minQualified“ Fachkräfte. */
export type Rule = {
  id: string; name: string; locationId: string | null; children: number; ratio: number;
  from: string; to: string; weekdays: number[]; minQualified: number;
};
export type StaffShift = { userId: string | null; start: Date; end: Date; locationId: string | null };

export const requiredStaff = (children: number, ratio: number) => (children <= 0 ? 0 : Math.ceil(children / ratio));

export type Gap = { from: string; to: string; have: number; need: number; qualHave: number; qualNeed: number };
export type Coverage = { applies: boolean; need: number; gaps: Gap[]; ok: boolean; /** Schließ-/Teamtag: keine Mindestbesetzung */ closedBy?: string };

const SLOT = 30;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Prüft für einen Tag in 30-Minuten-Schritten, ob genug Personen eingeplant sind.
 * Eine Person zählt, wenn ihre Schicht den ganzen Schritt abdeckt. Offene Schichten (ohne Person) und
 * Personen mit Abwesenheit zählen nicht. Pausen werden nicht abgezogen.
 */
export function coverage(rule: Rule, day: string, shifts: StaffShift[], ctx: { qualified: Set<string>; absent: Set<string>; closed?: (locationId: string | null, day: string) => string | null }): Coverage {
  const need = requiredStaff(rule.children, rule.ratio);
  const shut = ctx.closed?.(rule.locationId, day);
  if (shut) return { applies: false, need, gaps: [], ok: true, closedBy: shut };
  if (!rule.weekdays.includes(weekday(day))) return { applies: false, need, gaps: [], ok: true };
  const slots: Gap[] = [];
  for (let m = toMin(rule.from); m < toMin(rule.to); m += SLOT) {
    const a = zonedToUtc(day, hhmm(m))!;
    const end = m + SLOT >= 24 * 60 ? zonedToUtc(addDays(day, 1), "00:00")! : zonedToUtc(day, hhmm(m + SLOT))!;
    const here = new Set<string>();
    for (const s of shifts) {
      if (!s.userId || ctx.absent.has(s.userId)) continue;
      if (rule.locationId && s.locationId !== rule.locationId) continue;
      if (s.start <= a && s.end >= end) here.add(s.userId);
    }
    const qualHave = [...here].filter((u) => ctx.qualified.has(u)).length;
    if (here.size < need || qualHave < rule.minQualified) {
      slots.push({ from: hhmm(m), to: hhmm(Math.min(m + SLOT, 24 * 60)), have: here.size, need, qualHave, qualNeed: rule.minQualified });
    }
  }
  // gleiche Lücken am Stück zusammenfassen
  const gaps: Gap[] = [];
  for (const s of slots) {
    const last = gaps[gaps.length - 1];
    if (last && last.to === s.from && last.have === s.have && last.qualHave === s.qualHave) last.to = s.to;
    else gaps.push({ ...s });
  }
  return { applies: true, need, gaps, ok: gaps.length === 0 };
}

/** Springer, die im Zeitraum frei sind: keine überlappende Schicht, keine Abwesenheit. */
export function freeSpringers(day: string, gap: { from: string; to: string }, shifts: StaffShift[], springers: string[], absent: Set<string>): string[] {
  const a = zonedToUtc(day, gap.from)!, b = zonedToUtc(day, gap.to === "24:00" ? "23:59" : gap.to)!;
  return springers.filter((u) => !absent.has(u) && !shifts.some((s) => s.userId === u && s.start < b && s.end > a));
}
