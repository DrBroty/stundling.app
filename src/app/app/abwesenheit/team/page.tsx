import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getMemberships, listMembers } from "@/lib/service";
import { canSeeMembers } from "@/lib/roles";
import { companyState, fmtDays, listAbsences, TYPE_LABEL, teamAbsences, vacationBalance } from "@/lib/absence";
import { holidaysBetween } from "@/lib/holidays";
import { addDays, fmtDay, localDay, MONTH_NAMES, monthRange, shiftMonth, WEEKDAY_SHORT, weekday } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { decideAbsenceAction, saveVacationAction } from "../../../absence-actions";
import { AbsenceNav } from "../nav";

export const metadata = { title: "Teamkalender" };
export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { urlaub: "Urlaub", sonder: "Sonderurlaub", krank: "Krank", abwesend: "Abwesend" };

export default async function Team({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = localDay(new Date());
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : today.slice(0, 7);
  const range = monthRange(month)!;
  const year = Number(today.slice(0, 4));
  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === sp.firma) ?? ms[0];
    if (!current) return null;
    const lead = canSeeMembers(current.role);
    const cid = current.companyId;
    const members = lead ? await listMembers(c, cid) : [];
    return {
      current, lead, members,
      state: await companyState(c, cid),
      cal: await teamAbsences(c, cid, range.first, range.last),
      pending: lead ? await listAbsences(c, cid, { status: ["beantragt"], limit: 100 }) : [],
      balances: lead ? await Promise.all(members.map((m) => vacationBalance(c, cid, m.userId, year))) : [],
    };
  });
  if (!data) return <div className="card"><p>Sie gehören noch zu keiner Firma.</p></div>;
  const { current, lead, members, state, cal, pending, balances } = data;
  const cid = current.companyId;
  const hol = holidaysBetween(range.first, range.last, state);
  const days = Array.from({ length: range.count }, (_, i) => addDays(range.first, i));
  const people = [...new Map(cal.map((a) => [a.userId, a.name])).entries()];
  const q = (m: string) => `/app/abwesenheit/team?firma=${cid}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const nameOf = new Map(members.map((m) => [m.userId, m.name]));

  return (
    <>
      <h1>Teamkalender</h1>
      <AbsenceNav active="team" companyId={cid} />

      {lead && pending.length > 0 && (
        <section className="card">
          <h2>Offene Anträge ({pending.length})</h2>
          <ul className="list">
            {pending.map((a) => (
              <li key={a.id}>
                <p style={{ margin: 0 }}><strong>{a.userName}</strong> · {TYPE_LABEL[a.type]} · {fmtDay(a.from)}{a.to !== a.from && ` – ${fmtDay(a.to)}`} · {fmtDays(a.days)}</p>
                {a.note && <p className="muted hint" style={{ margin: ".2rem 0 0" }}>{a.note}</p>}
                <ActionForm action={decideAbsenceAction} submit="" className="decide">
                  <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="id" value={a.id} />
                  <label htmlFor={`n-${a.id}`}>Notiz (bei Ablehnung Pflicht)</label>
                  <input id={`n-${a.id}`} name="note" maxLength={500} />
                  <div className="row" style={{ marginTop: ".75rem" }}>
                    <button className="primary" name="decision" value="ja">Genehmigen</button>
                    <button className="danger" name="decision" value="nein">Ablehnen</button>
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="week-nav">
        <Link className="btn small" href={q(shiftMonth(month, -1))}>← {MONTH_NAMES[(mm + 10) % 12]}</Link>
        <strong>{MONTH_NAMES[mm - 1]} {y}</strong>
        <Link className="btn small" href={q(shiftMonth(month, 1))}>{MONTH_NAMES[mm % 12]} →</Link>
      </div>
      {people.length === 0 ? <p className="muted">Niemand ist in diesem Monat abwesend.</p> : (
        <div className="cal-scroll">
          <table className="cal">
            <thead>
              <tr><th scope="col">Name</th>{days.map((d) => (
                <th key={d} scope="col" className={`${[0, 6].includes(weekday(d)) ? "we" : hol.has(d) ? "hol" : ""}${d === today ? " today" : ""}`} title={hol.get(d)}>
                  {WEEKDAY_SHORT[weekday(d)].slice(0, 1)}<br />{Number(d.slice(8))}
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {people.map(([uid, name]) => (
                <tr key={uid}>
                  <th scope="row">{name}</th>
                  {days.map((d) => {
                    const a = cal.find((x) => x.userId === uid && x.from <= d && x.to >= d);
                    const free = [0, 6].includes(weekday(d)) || hol.has(d);
                    return <td key={d} className={a ? a.kind : free ? ([0, 6].includes(weekday(d)) ? "we" : "hol") : undefined} title={a ? `${name}: ${KIND_LABEL[a.kind]}` : hol.get(d)}>{a ? <span className="sr-only">{KIND_LABEL[a.kind]}</span> : null}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="legend">
        <span><i style={{ background: "var(--primary)" }} />Urlaub</span>
        <span><i style={{ background: "color-mix(in srgb, var(--primary) 55%, var(--card))" }} />Sonderurlaub</span>
        {lead ? <span><i style={{ background: "var(--danger)" }} />Krank</span> : <span><i style={{ background: "var(--muted)" }} />Abwesend</span>}
        <span><i style={{ background: "color-mix(in srgb, var(--accent) 22%, var(--card))", border: "1px solid var(--border)" }} />Feiertag{hol.size > 0 && ` (${[...hol.values()].join(", ")})`}</span>
      </p>
      {!state && <p className="muted hint">Ohne Bundesland gelten nur bundesweite Feiertage. Das Bundesland trägt der Inhaber unter <Link href={`/app/firma?firma=${cid}`}>Firma</Link> ein.</p>}

      {lead && (
        <section className="card" style={{ marginTop: "1rem" }}>
          <h2>Urlaubsanspruch {year}</h2>
          <ul className="list">
            {members.map((m, i) => (
              <li key={m.userId}>
                <p style={{ margin: 0 }}><strong>{nameOf.get(m.userId)}</strong> <span className="muted">· noch frei: {fmtDays(balances[i].remaining)}</span></p>
                <ActionForm action={saveVacationAction} submit="Speichern">
                  <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={m.userId} /><input type="hidden" name="year" value={year} />
                  <div className="row" style={{ gap: ".75rem", alignItems: "flex-start" }}>
                    <div style={{ flex: 1 }}><label htmlFor={`d-${m.userId}`}>Tage pro Jahr</label><input id={`d-${m.userId}`} name="days" inputMode="decimal" defaultValue={String(balances[i].entitlement).replace(".", ",")} required /></div>
                    <div style={{ flex: 1 }}><label htmlFor={`c-${m.userId}`}>Übertrag aus {year - 1}</label><input id={`c-${m.userId}`} name="carryover" inputMode="decimal" defaultValue={String(balances[i].carryover).replace(".", ",")} /></div>
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
