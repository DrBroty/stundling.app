import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { holidayBook, teamAbsences, TYPE_LABEL, type AbsenceType } from "@/lib/absence";
import { holidaysBetween } from "@/lib/holidays";
import { listLocations } from "@/lib/plan";
import { KIND_LABEL, listClosures } from "@/lib/closures";
import { CATEGORY_LABEL, listCalendar, type Category } from "@/lib/calendar";
import { addDays, isoWeek, localDay, mondayOf, MONTH_NAMES, monthRange, shiftMonth, WEEKDAY_SHORT, weekday, fmtDay } from "@/lib/time";
import { CalendarBoard, type CalDay, type CalItem } from "@/components/CalendarBoard";

export const metadata = { title: "Kalender" };
export const dynamic = "force-dynamic";

const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const TONE: Record<Category, CalItem["tone"]> = { reservierung: 1, veranstaltung: 3, termin: 4, intern: 0, sonstiges: 0 };

export default async function KalenderPage({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string; woche?: string; ansicht?: string; q?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = localDay(new Date());
  const view = sp.ansicht === "woche" ? "woche" : "monat";
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : (sp.woche && dayRe.test(sp.woche) ? sp.woche : today).slice(0, 7);
  const range = monthRange(month)!;
  const monday = mondayOf(sp.woche && dayRe.test(sp.woche) ? sp.woche : sp.monat ? range.first : today);
  const from = view === "woche" ? monday : mondayOf(range.first);
  const to = view === "woche" ? addDays(monday, 6) : addDays(mondayOf(range.last), 6);
  const needle = (sp.q ?? "").trim().toLowerCase().slice(0, 60);

  const data = await asUser(getPool(), user.id, async (c) => {
    const { current } = await pickCompany(c, user.id, sp.firma);
    if (!current) return null;
    const hr = (await holidayBook(c, current.companyId)).of(user.id);
    return {
      current,
      entries: await listCalendar(c, current.companyId, from, to),
      away: await teamAbsences(c, current.companyId, from, to),
      closures: await listClosures(c, current.companyId, from, to),
      locations: new Map((await listLocations(c, current.companyId)).map((l) => [l.id, l.name])),
      holidays: holidaysBetween(from, to, hr.state, hr.extras),
    };
  });
  if (!data) return <div className="card"><p>Sie gehören noch zu keiner Firma. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, entries, away, closures, locations, holidays } = data;
  const lead = canSeeMembers(current.role);

  const days: CalDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const items: CalItem[] = [];
    for (const cl of closures) if (cl.from <= d && d <= cl.to) items.push({ key: `c${cl.id}${d}`, kind: "closure", title: cl.locationId && locations.has(cl.locationId) ? `${cl.name} (${locations.get(cl.locationId)})` : cl.name, label: KIND_LABEL[cl.kind], tone: 0 });
    for (const a of away) if (a.from <= d && d <= a.to) items.push({ key: `a${a.userId}${a.from}${d}`, kind: "absence", title: a.name, label: a.kind === "abwesend" ? "Abwesend" : (TYPE_LABEL[a.kind as AbsenceType] ?? "Abwesend"), tone: 2 });
    for (const e of entries) if (e.day === d) items.push({ key: `e${e.id}`, kind: "entry", id: e.id, time: e.time, title: e.title, label: undefined, tone: TONE[e.category], note: [CATEGORY_LABEL[e.category], e.note].filter(Boolean).join(" · ") });
    const shown = needle ? items.filter((i) => `${i.title} ${i.label ?? ""}`.toLowerCase().includes(needle)) : items;
    days.push({ day: d, num: Number(d.slice(8)), dim: view === "monat" && d.slice(0, 7) !== month, today: d === today, weekday: WEEKDAY_SHORT[weekday(d)], holiday: holidays.get(d), items: shown });
  }

  const base = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams({ firma: current.companyId });
    if (view === "woche") { p.set("ansicht", "woche"); p.set("woche", monday); } else p.set("monat", month);
    if (needle) p.set("q", needle);
    for (const [k, v] of Object.entries(extra)) { if (v === null) p.delete(k); else p.set(k, v); }
    return `/app/kalender?${p}`;
  };
  const label = view === "woche" ? `KW ${isoWeek(monday)} · ${fmtDay(monday).slice(0, 5)} – ${fmtDay(addDays(monday, 6))}` : `${MONTH_NAMES[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  const prev = view === "woche" ? base({ woche: addDays(monday, -7) }) : base({ monat: shiftMonth(month, -1) });
  const next = view === "woche" ? base({ woche: addDays(monday, 7) }) : base({ monat: shiftMonth(month, 1) });
  const jump = view === "woche" ? base({ woche: today }) : base({ monat: today.slice(0, 7) });

  return (
    <>
      <h1>Kalender</h1>
      <CalendarBoard
        companyId={current.companyId} canEdit={lead} days={days} view={view}
        toolbar={
          <>
            <fieldset className="seg" aria-label="Zeitraum wählen">
              <Link href={prev} aria-label="Zurück">‹</Link>
              <Link href={jump} className="seg-label">{label}</Link>
              <Link href={next} aria-label="Weiter">›</Link>
            </fieldset>
            <fieldset className="seg" aria-label="Ansicht">
              <Link href={`/app/kalender?firma=${current.companyId}&monat=${view === "woche" ? monday.slice(0, 7) : month}`} aria-current={view === "monat"}>Monat</Link>
              <Link href={`/app/kalender?firma=${current.companyId}&ansicht=woche&woche=${view === "woche" ? monday : (month === today.slice(0, 7) ? today : range.first)}`} aria-current={view === "woche"}>Woche</Link>
            </fieldset>
            <form method="get" className="cal-search">
              <input type="hidden" name="firma" value={current.companyId} />
              {view === "woche" ? <><input type="hidden" name="ansicht" value="woche" /><input type="hidden" name="woche" value={monday} /></> : <input type="hidden" name="monat" value={month} />}
              <input type="search" name="q" defaultValue={needle} placeholder="Suchen…" aria-label="Kalender durchsuchen" />
            </form>
          </>
        }
      />
    </>
  );
}
