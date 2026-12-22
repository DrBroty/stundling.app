import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { listMembers } from "@/lib/service";
import { listEntriesDuring, type Entry } from "@/lib/worktime";
import { listShifts, shiftMinutes } from "@/lib/plan";
import { absentShifts, listAbsences, TYPE_LABEL } from "@/lib/absence";
import { listSwaps } from "@/lib/swap";
import { listCalendar } from "@/lib/calendar";
import { listPay, euro } from "@/lib/pay";
import { listTerminals } from "@/lib/terminal";
import { axis, coversShift, hourOn, netOn, shareOf } from "@/lib/today";
import { addDays, fmtTime, localDay, zonedToUtc } from "@/lib/time";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Heute" };
export const dynamic = "force-dynamic";

export default async function Heute({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const today = localDay(now);
  const day = { from: zonedToUtc(today, "00:00")!, to: zonedToUtc(addDays(today, 1), "00:00")! };
  const data = await asUser(getPool(), user.id, async (c) => {
    const { current } = await pickCompany(c, user.id, sp.firma);
    if (!current || !canSeeMembers(current.role)) return null;
    const cid = current.companyId;
    const members = await listMembers(c, cid);
    // Auch Uhren und Nachtschichten, die gestern begonnen haben und in den heutigen Tag reichen
    const entries = new Map<string, Entry[]>(members.map((m) => [m.userId, []]));
    for (const e of await listEntriesDuring(c, cid, day.from, day.to)) entries.get(e.userId)?.push(e);
    return {
      current, members, entries,
      shifts: (await listShifts(c, cid, addDays(today, -1), 2)).filter((s) => s.userId && entries.has(s.userId) && s.endsAt > day.from),
      absent: new Map((await absentShifts(c, cid, addDays(today, -1), today)).map((a) => [a.shiftId, a.kind])),
      pending: await listAbsences(c, cid, { status: ["beantragt"] }),
      swaps: (await listSwaps(c, cid, now)).filter((s) => s.status === "angenommen"),
      cal: await listCalendar(c, cid, today, today),
      pay: await listPay(c, cid),
      terminals: (await listTerminals(c, cid)).filter((t) => !t.revoked),
    };
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, members, entries, shifts, absent, pending, swaps, cal, pay, terminals } = data;
  const cid = current.companyId;
  const name = new Map(members.map((m) => [m.userId, m.name]));
  const first = (id: string) => (name.get(id) ?? "").split(" ")[0];

  const present = members.filter((m) => entries.get(m.userId)!.some((e) => !e.endedAt));
  const planned = new Set(shifts.filter((s) => !absent.has(s.id)).map((s) => s.userId!));
  const wage = (uid: string) => pay.get(uid)?.hourlyCents ?? 0;
  const costNow = [...entries].reduce((a, [uid, es]) => a + Math.round((es.reduce((x, e) => x + netOn(e, now, day), 0) / 3600) * wage(uid)), 0);
  const costPlan = shifts.filter((s) => !absent.has(s.id)).reduce((a, s) => a + Math.round((shiftMinutes(s) / 60) * shareOf(s.startsAt, s.endsAt, day) * wage(s.userId!)), 0);

  const rowsIds = [...new Set([...shifts.map((s) => s.userId!), ...members.filter((m) => entries.get(m.userId)!.length).map((m) => m.userId)])];
  const hour = (d: Date) => hourOn(d, day);
  const nowH = hour(now);
  // Der Zeitstrahl wird so breit wie nötig: Frühschichten und Nachtschichten passen hinein
  const scale = axis([nowH, ...shifts.flatMap((s) => [hour(s.startsAt), hour(s.endsAt)]), ...[...entries.values()].flat().flatMap((e) => [hour(e.startedAt), hour(e.endedAt ?? now)])]);
  const pos = (h: number) => `${Math.max(0, Math.min(100, ((h - scale.start) / (scale.end - scale.start)) * 100))}%`;
  const width = (a: Date, b: Date) => `calc(${pos(hour(b))} - ${pos(hour(a))})`;
  const started = (s: (typeof shifts)[number]) => entries.get(s.userId!)!.some((e) => coversShift(e, s));

  const todo: { tag: string; text: string; href: string }[] = [
    ...pending.map((a) => ({ tag: "Antrag", text: `${a.userName}: ${TYPE_LABEL[a.type]} wartet auf Entscheidung`, href: `/app/abwesenheit/team?firma=${cid}` })),
    ...swaps.map((s) => ({ tag: "Tausch", text: `${s.fromName} und ${s.toName ?? "Kollege"} warten auf Genehmigung`, href: `/app/plan?firma=${cid}` })),
    ...members.flatMap((m) => entries.get(m.userId)!.filter((e) => !e.endedAt && now.getTime() - e.startedAt.getTime() > 12 * 3600_000).map((e) => ({ tag: "Stempeln", text: `${m.name} ist seit über 12 Stunden eingestempelt`, href: `/app/zeit/eintrag/${e.id}` }))),
    ...shifts.filter((s) => s.published && s.startsAt < new Date(now.getTime() - 15 * 60_000) && !absent.has(s.id) && !started(s)).map((s) => ({ tag: "Fehlt", text: `${name.get(s.userId!) ?? "Person"} hat die Schicht ${fmtTime(s.startsAt)} nicht begonnen`, href: `/app/plan?firma=${cid}` })),
  ];
  const next = cal.find((e) => e.time && e.time >= fmtTime(now)) ?? cal[0];

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-sub">{new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "Europe/Berlin" }).format(now)}</p>
          <h1>Heute im Betrieb</h1>
        </div>
      </div>
      <div className="today-cards">
        <section className="card" aria-label="Team heute">
          <span className="muted">Team heute</span>
          <strong className="big-num">{present.length} von {Math.max(planned.size, present.length)} da</strong>
          <div className="chips-static">{present.map((m) => <span key={m.userId} className="chip-on"><i aria-hidden="true" />{first(m.userId)}</span>)}{present.length === 0 && <span className="muted">Niemand eingestempelt</span>}</div>
        </section>
        <section className="card" aria-label="Lohnkosten heute">
          <span className="muted">Lohnkosten heute</span>
          <strong className="big-num">{costPlan ? euro(costNow) : "–"}</strong>
          {costPlan > 0 && <span className="meter" aria-hidden="true"><i className="meter-ist" style={{ width: `${Math.min(100, (costNow / costPlan) * 100)}%` }} /></span>}
          <span className="muted hint">{costPlan ? `Plan für den Tag ${euro(costPlan)}` : "Kein Stundenlohn hinterlegt oder nichts geplant"}</span>
        </section>
        <section className="card" aria-label="Kalender heute">
          <span className="muted">Kalender heute</span>
          <strong className="big-num">{cal.length}</strong>
          <span className="muted hint">{next ? `Nächstes: ${next.time ? `${next.time} · ` : ""}${next.title}` : "Keine Einträge"}</span>
        </section>
        <section className="card" aria-label="Terminals">
          <span className="muted">Terminals</span>
          <strong className="big-num">{terminals.filter((t) => t.lastSeenAt && now.getTime() - t.lastSeenAt.getTime() < 5 * 60_000).length} von {terminals.length} online</strong>
          <Link className="muted hint" href={`/app/firma?firma=${cid}&ansicht=terminals`}>Terminals verwalten</Link>
        </section>
      </div>

      <section className="card" aria-label="Braucht Sie">
        <div className="sec-head"><h2>Braucht Sie</h2>{todo.length > 0 && <span className="badge live">{todo.length}</span>}</div>
        {todo.length === 0 ? <p className="ok" style={{ margin: 0 }}>Alles in Ordnung. Nichts wartet auf Sie.</p> : (
          <ul className="list">{todo.map((t, i) => <li key={i}><Link href={t.href} className="todo-row"><span className={`badge${t.tag === "Fehlt" ? " danger" : t.tag === "Stempeln" ? " warn" : ""}`}>{t.tag}</span><span>{t.text}</span><span className="settings-go"><Icon name="chevron" size={18} /></span></Link></li>)}</ul>
        )}
      </section>

      <section className="card" aria-label="Zeitstrahl heute">
        <div className="row between"><h2 style={{ margin: 0 }}>Zeitstrahl</h2>
          <span className="legend"><span><i className="lg da" />da</span><span><i className="lg soon" />kommt noch</span><span><i className="lg miss" />fehlt noch</span><span><i className="lg done" />fertig</span></span>
        </div>
        {rowsIds.length === 0 ? <div className="empty"><strong>Heute ist niemand eingeplant</strong><span>Sobald Schichten veröffentlicht sind oder jemand stempelt, erscheint hier der Tagesverlauf.</span></div> : (
          <div className="tl"><div className="tl-in">
            <div className="tl-axis">{scale.ticks.map((h) => <span key={h} style={{ left: pos(h) }}>{h === 24 ? "24" : h}</span>)}</div>
            {rowsIds.map((uid) => {
              const mine = shifts.filter((s) => s.userId === uid);
              const es = entries.get(uid) ?? [];
              return (
                <div key={uid} className="tl-row">
                  <span className="tl-name">{first(uid)}</span>
                  <span className="tl-track">
                    {mine.map((s) => {
                      const off = absent.get(s.id), here = es.filter((e) => coversShift(e, s));
                      const cls = here.some((e) => !e.endedAt) ? "da" : here.length ? "done" : off ? "off" : s.startsAt < now ? "miss" : "soon";
                      return <span key={s.id} className={`tl-bar ${cls}`} style={{ left: pos(hour(s.startsAt)), width: width(s.startsAt, s.endsAt) }}>{cls === "off" ? (off === "krank" ? "Krank" : "Abwesend") : `${fmtTime(s.startsAt)}–${fmtTime(s.endsAt)}`}</span>;
                    })}
                    {mine.length === 0 && es.map((e) => <span key={e.id} className={`tl-bar ${e.endedAt ? "done" : "da"}`} style={{ left: pos(hour(e.startedAt)), width: width(e.startedAt, e.endedAt ?? now) }}>{fmtTime(e.startedAt)}</span>)}
                  </span>
                </div>
              );
            })}
            <span className="tl-now" style={{ left: `calc(6rem + (100% - 6rem) * ${(nowH - scale.start) / (scale.end - scale.start)})` }} aria-hidden="true" />
          </div></div>
        )}
      </section>
    </>
  );
}
