import Link from "next/link";
import { MonthNav } from "@/components/MonthNav";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { holidayBook, fmtDays, listAbsences, TYPE_LABEL, teamAbsences } from "@/lib/absence";
import { holidaysBetween } from "@/lib/holidays";
import { addDays, fmtDay, localDay, MONTH_NAMES, monthRange, shiftMonth, WEEKDAY_SHORT, weekday } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { decideAbsenceAction } from "../../../absence-actions";
import { AbsenceNav } from "../nav";

export const metadata = { title: "Teamkalender" };
export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { urlaub: "Urlaub", sonder: "Sonderurlaub", ausgleich: "Freizeitausgleich", krank: "Krank", abwesend: "Abwesend" };

export default async function Team({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = localDay(new Date());
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : today.slice(0, 7);
  const range = monthRange(month)!;
  const data = await asUser(getPool(), user.id, async (c) => {
    const { current } = await pickCompany(c, user.id, sp.firma);
    if (!current) return null;
    const lead = canSeeMembers(current.role);
    const cid = current.companyId;
    return {
      current, lead,
      book: await holidayBook(c, cid),
      cal: await teamAbsences(c, cid, range.first, range.last),
      pending: lead ? await listAbsences(c, cid, { status: ["beantragt"], limit: 100 }) : [],
    };
  });
  if (!data) return <div className="card"><p>Sie gehören noch zu keiner Firma.</p></div>;
  const { current, lead, book, cal, pending } = data;
  const state = book.company.state;
  const cid = current.companyId;
  const hol = holidaysBetween(range.first, range.last, state, book.company.extras);
  const holNames = [...hol].filter(([d]) => d >= range.first && d <= range.last).map(([, n]) => n);
  const holOf = (uid: string) => { const r = book.of(uid); return r.state === state ? hol : holidaysBetween(range.first, range.last, r.state, r.extras); };
  const days = Array.from({ length: range.count }, (_, i) => addDays(range.first, i));
  const people = [...new Map(cal.map((a) => [a.userId, a.name])).entries()];
  const q = (m: string) => `/app/abwesenheit/team?firma=${cid}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);

  return (
    <>
      <h1>Urlaub und Abwesenheit</h1>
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

      <div className="toolbar">
        <MonthNav prev={q(shiftMonth(month, -1))} next={q(shiftMonth(month, 1))} label={`${MONTH_NAMES[mm - 1]} ${y}`} prevLabel={MONTH_NAMES[(mm + 10) % 12]} nextLabel={MONTH_NAMES[mm % 12]} />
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
              {people.map(([uid, name]) => {
                const ph = holOf(uid);
                return (
                <tr key={uid}>
                  <th scope="row">{name}</th>
                  {days.map((d) => {
                    const a = cal.find((x) => x.userId === uid && x.from <= d && x.to >= d);
                    const free = [0, 6].includes(weekday(d)) || ph.has(d);
                    return <td key={d} className={a ? a.kind : free ? ([0, 6].includes(weekday(d)) ? "we" : "hol") : undefined} title={a ? `${name}: ${KIND_LABEL[a.kind]}` : ph.get(d)}>{a ? <span className="sr-only">{KIND_LABEL[a.kind]}</span> : null}</td>;
                  })}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="legend">
        {["urlaub", "sonder", "ausgleich", "krank", "abwesend"].filter((k) => (lead ? k !== "abwesend" : k === "abwesend" || cal.some((a) => a.kind === k)))
          .map((k) => <span key={k}><i className={`lg-abs ${k}`} />{KIND_LABEL[k]}</span>)}
        <span><i className="lg-abs hol" />Feiertag{holNames.length > 0 && ` (${holNames.join(", ")})`}</span>
        <span><i className="lg-abs we" />Wochenende</span>
      </p>
      {!state && <p className="muted hint">Ohne Bundesland gelten nur bundesweite Feiertage. Das Bundesland trägt der Inhaber unter <Link href={`/app/firma?firma=${cid}`}>Firma</Link> ein.</p>}

      {lead && <p className="muted hint">Urlaubstage und Übertrag pro Person stellen Sie unter <Link href={`/app/mitarbeiter?firma=${cid}`}>Mitarbeiter</Link> ein.</p>}
    </>
  );
}
