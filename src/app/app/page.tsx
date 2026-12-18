import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { listMyUpcoming, type Shift } from "@/lib/plan";
import { listAbsences } from "@/lib/absence";
import { getRunning, listEntries, loadMonth } from "@/lib/worktime";
import { netSeconds } from "@/lib/calc";
import { addDays, fmtMinutes, fmtTime, localDay, WEEKDAY_SHORT, weekday, zonedToUtc } from "@/lib/time";
import { Stempeluhr } from "@/components/Stempeluhr";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Übersicht" };
export const dynamic = "force-dynamic";

const dayFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const memberships = await getMemberships(c, user.id);
    const current = memberships.find((m) => m.companyId === firma) ?? memberships[0];
    const today = localDay(new Date());
    const monday = addDays(today, -((weekday(today) + 6) % 7));
    const week = current ? await listEntries(c, current.companyId, user.id, zonedToUtc(monday, "00:00")!, zonedToUtc(addDays(monday, 7), "00:00")!) : [];
    const running = await getRunning(c, user.id);
    const month = current ? await loadMonth(c, current.companyId, user.id, today.slice(0, 7), new Date()) : null;
    const shifts: Shift[] = current ? (await listMyUpcoming(c, user.id, new Date(), 5)).filter((x) => x.companyId === current.companyId) : [];
    const lead = !!current && canSeeMembers(current.role);
    const requests = lead ? (await listAbsences(c, current.companyId, { status: ["beantragt"] })).length : 0;
    return { memberships, current, week, monday, today, running, shifts, balance: month?.overview.balanceMin ?? null, lead, requests };
  });
  const { memberships, current, week, monday, today, running, shifts, balance, lead, requests } = data;
  const recent = [...week].filter((e) => e.endedAt).reverse().slice(0, 5);
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(now));
  const greeting = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const min = week.filter((e) => localDay(e.startedAt) === day).reduce((a, e) => a + netSeconds(e, now), 0) / 60;
    return { day, min };
  });
  const weekMin = days.reduce((a, d) => a + d.min, 0);
  const todayMin = days.find((d) => d.day === today)?.min ?? 0;
  const scale = Math.max(8 * 60, ...days.map((d) => d.min));
  // Läuft die Zeit in einer anderen Firma, zeigt die Stempeluhr diese Firma (wie auf der Stempelseite)
  const stampAt = (running && memberships.find((m) => m.companyId === running.companyId)) || current;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-sub">{new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "Europe/Berlin" }).format(now)}</p>
          <h1>{greeting}, {user.name.split(" ")[0]}</h1>
        </div>
      </div>

      {memberships.length > 1 && (
        <nav className="seg company-switch" aria-label="Firma wählen">
          {memberships.map((m) => (
            <Link key={m.companyId} href={`/app?firma=${m.companyId}`} aria-current={m.companyId === current?.companyId ? "page" : undefined}>{m.companyName}</Link>
          ))}
        </nav>
      )}

      {!current && (
        <section className="status-box">
          <span className="status-ico"><Icon name="building" /></span>
          <h2>Noch keine Firma</h2>
          <p className="muted">Sie gehören noch zu keiner Firma. Öffnen Sie den Einladungslink aus Ihrer E-Mail oder legen Sie selbst eine Firma an.</p>
          <div className="row"><Link className="btn primary" href="/app/firma">Firma anlegen</Link></div>
        </section>
      )}

      {current && (
        <div className="dash">
          <div className="stack" style={{ gap: "var(--s-5)" }}>
            <Stempeluhr
              compact
              userId={user.id}
              companyId={stampAt!.companyId}
              companyName={stampAt!.companyName}
              todayLabel={todayMin > 0 ? `Heute bisher ${fmtMinutes(todayMin)} gearbeitet.` : undefined}
              server={running ? {
                id: running.id, companyId: running.companyId, startedAt: running.startedAt.toISOString(),
                breakStartedAt: running.breakStartedAt?.toISOString() ?? null, breakSeconds: running.breakSeconds,
              } : null}
            />

            <section aria-labelledby="woche-h">
              <div className="sec-head"><h2 id="woche-h">Diese Woche</h2><Link className="btn small ghost" href={`/app/zeit/monat?firma=${current.companyId}`}>Monatsübersicht</Link></div>
              <div className="weekstrip">
                {days.map((d) => (
                  <div key={d.day} className={`wd${d.day === today ? " today" : ""}${weekday(d.day) % 6 === 0 ? " we" : ""}`}>
                    <span>{WEEKDAY_SHORT[weekday(d.day)]} {Number(d.day.slice(8))}.</span>
                    <span className="wd-bar" aria-hidden="true"><i style={{ height: `${Math.min(100, (d.min / scale) * 100)}%` }} /></span>
                    <em>{d.min > 0 ? fmtMinutes(d.min) : "–"}</em>
                  </div>
                ))}
              </div>
            </section>

            <div className="figures" style={{ "--cols": balance !== null ? 3 : 2 } as React.CSSProperties}>
              <div><span>Heute</span><strong>{fmtMinutes(todayMin)}</strong></div>
              <div><span>Diese Woche</span><strong>{fmtMinutes(weekMin)}</strong></div>
              {balance !== null && <div><span>Überstundenkonto</span><strong className={balance < 0 ? "neg" : undefined}>{fmtMinutes(balance, true)}</strong><small>Stand heute, inkl. Vormonate</small></div>}
            </div>
          </div>

          <div className="dash-side">
            {lead && (
              <section aria-labelledby="leitung-h">
                <h2 id="leitung-h" className="settings-group" style={{ marginTop: 0 }}>Für die Leitung</h2>
                <ul className="settings-list">
                  <li><Link href={`/app/abwesenheit/team?firma=${current.companyId}`}><span className="settings-ico"><Icon name="palm" /></span><span className="settings-text"><strong>Urlaubsanträge</strong><small>{requests === 0 ? "Keine offenen Anträge" : `${requests} ${requests === 1 ? "Antrag wartet" : "Anträge warten"} auf Entscheidung`}</small></span>{requests > 0 && <span className="badge live">{requests}</span>}<span className="settings-go"><Icon name="chevron" /></span></Link></li>
                  <li><Link href={`/app/heute?firma=${current.companyId}`}><span className="settings-ico"><Icon name="monitor" /></span><span className="settings-text"><strong>Heute im Betrieb</strong><small>Wer ist da, wer fehlt, was braucht Sie</small></span><span className="settings-go"><Icon name="chevron" /></span></Link></li>
                  <li><Link href={`/app/zeit/team?firma=${current.companyId}`}><span className="settings-ico"><Icon name="check" /></span><span className="settings-text"><strong>Monatsfreigabe</strong><small>Stunden prüfen und freigeben</small></span><span className="settings-go"><Icon name="chevron" /></span></Link></li>
                </ul>
              </section>
            )}

            <section className="card" aria-labelledby="schichten-h">
              <div className="sec-head"><h2 id="schichten-h">Nächste Schichten</h2><Link className="btn small ghost" href={`/app/plan?firma=${current.companyId}`}>Dienstplan</Link></div>
              {shifts.length === 0 ? <p className="muted">Keine veröffentlichten Schichten. Sobald die Leitung den Dienstplan veröffentlicht, stehen Ihre Schichten hier.</p> : (
                <ul className="list entry-list">
                  {shifts.map((x) => (
                    <li key={x.id}>
                      <span className="when">{dayFmt.format(x.startsAt)} <strong>{fmtTime(x.startsAt)}–{fmtTime(x.endsAt)}</strong></span>
                      <span className="what">{x.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card" aria-labelledby="buchungen-h">
              <div className="sec-head"><h2 id="buchungen-h">Letzte Buchungen</h2><Link className="btn small ghost" href={`/app/zeit/monat?firma=${current.companyId}`}>Alle</Link></div>
              {recent.length === 0 ? <p className="muted">Diese Woche noch nichts gebucht.</p> : (
                <ul className="list entry-list">
                  {recent.map((e) => (
                    <li key={e.id}>
                      <span className="when">{dayFmt.format(e.startedAt)} <span className="muted">{fmtTime(e.startedAt)}–{e.endedAt && fmtTime(e.endedAt)}</span></span>
                      <span className="what"><strong className="tnum" style={{ color: "var(--ink)" }}>{fmtMinutes(netSeconds(e, now) / 60)}</strong>{e.source === "manual" && <><br /><small>nachgetragen</small></>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
