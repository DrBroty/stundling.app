import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { listMyUpcoming, type Shift } from "@/lib/plan";
import { getRunning, listEntries, loadMonth } from "@/lib/worktime";
import { netSeconds } from "@/lib/calc";
import { addDays, fmtMinutes, fmtTime, localDay, WEEKDAY_SHORT, weekday, zonedToUtc } from "@/lib/time";

export const metadata = { title: "Übersicht" };
export const dynamic = "force-dynamic";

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
    return { memberships, current, week, monday, today, running, shifts, balance: month?.overview.balanceMin ?? null };
  });
  const { memberships, current, week, monday, today, running, shifts, balance } = data;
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

  return (
    <>
      <p className="muted" style={{ margin: 0 }}>{new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "Europe/Berlin" }).format(now)}</p>
      <h1 style={{ marginBottom: ".25rem" }}>{greeting}, {user.name.split(" ")[0]}</h1>
      <p className="muted row" style={{ gap: ".5rem" }}>{current ? <Link href={`/app/firma?firma=${current.companyId}`}>{current.companyName}</Link> : "Übersicht"}{current && <span className="badge">{ROLE_LABEL[current.role]}</span>}</p>

      {current && (
        <>
          <div className="weekstrip" aria-label="Diese Woche">
            {days.map((d) => (
              <div key={d.day} className={`wd${d.day === today ? " today" : ""}${weekday(d.day) % 6 === 0 ? " we" : ""}`}>
                <span>{WEEKDAY_SHORT[weekday(d.day)]}</span>
                <strong>{Number(d.day.slice(8))}</strong>
                <em>{d.min > 0 ? fmtMinutes(d.min) : "–"}</em>
              </div>
            ))}
          </div>
          <div className="stats stats3">
            <Link className="card stamp-card" href={`/app/zeit?firma=${current.companyId}`}>
              <span className="muted">{running ? "Eingestempelt" : "Bereit"}</span><strong>{running ? "Zur Stempeluhr" : "Einstempeln"}</strong>
            </Link>
            <div className="card"><span className="muted">Heute</span><strong>{fmtMinutes(todayMin)}</strong></div>
            <div className="card"><span className="muted">Diese Woche</span><strong>{fmtMinutes(weekMin)}</strong></div>
            {balance !== null && <div className="card"><span className="muted">Überstundenkonto</span><strong className={balance < 0 ? "neg" : undefined}>{fmtMinutes(balance, true)}</strong></div>}
          </div>
          <section className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>Nächste Schichten</h2><Link className="btn small ghost" href={`/app/plan?firma=${current.companyId}`}>Dienstplan</Link></div>
            {shifts.length === 0 ? <p className="muted" style={{ margin: ".75rem 0 0" }}>Keine veröffentlichten Schichten.</p> : (
              <ul className="list" style={{ marginTop: ".5rem" }}>
                {shifts.map((x) => (
                  <li key={x.id} className="row between">
                    <span>{new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" }).format(x.startsAt)} · {fmtTime(x.startsAt)} – {fmtTime(x.endsAt)}</span>
                    <span className="muted">{x.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>Letzte Buchungen</h2><Link className="btn small ghost" href={`/app/zeit/monat?firma=${current.companyId}`}>Monat ansehen</Link></div>
            {recent.length === 0 ? <p className="muted" style={{ margin: ".75rem 0 0" }}>Diese Woche noch nichts gebucht.</p> : (
              <ul className="list" style={{ marginTop: ".5rem" }}>
                {recent.map((e) => (
                  <li key={e.id} className="row between">
                    <span>{new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" }).format(e.startedAt)} · {fmtTime(e.startedAt)} – {e.endedAt && fmtTime(e.endedAt)}</span>
                    <span className="num">{fmtMinutes(netSeconds(e, now) / 60)}{e.source === "manual" && <span className="badge" style={{ marginLeft: ".5rem" }}>nachgetragen</span>}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {memberships.length > 1 && (
        <nav className="row" aria-label="Firma wählen" style={{ marginBottom: "1rem" }}>
          {memberships.map((m) => (
            <Link key={m.companyId} className="btn small" href={`/app?firma=${m.companyId}`} aria-current={m.companyId === current?.companyId}>
              {m.companyName}
            </Link>
          ))}
        </nav>
      )}

      {!current && <div className="card"><p>Sie gehören noch zu keiner Firma. Bitte Einladung annehmen.</p></div>}

    </>
  );
}
