import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships, listMembers } from "@/lib/service";
import { loadMonth } from "@/lib/worktime";
import { costRows } from "@/lib/costs";
import { euro, getRules, minijobMonthLimitCents } from "@/lib/pay";
import { fmtMinutes, localDay, MONTH_NAMES, monthRange, shiftMonth } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { saveRulesAction } from "../../../profile-actions";
import { TeamTabs } from "@/components/TeamTabs";

export const metadata = { title: "Personalkosten" };
export const dynamic = "force-dynamic";

export default async function KostenPage({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : shiftMonth(localDay(now).slice(0, 7), -1);

  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === sp.firma) ?? ms[0];
    if (!current || !canSeeMembers(current.role)) return null;
    const rows = await costRows(c, current.companyId, await listMembers(c, current.companyId), month, now, loadMonth);
    return { current, rows, rules: await getRules(c, current.companyId) };
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, rows, rules } = data;
  const cid = current.companyId;
  const q = (m: string) => `/app/zeit/kosten?firma=${cid}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const sum = rows.reduce((a, r) => ({ base: a.base + r.gross.base, extra: a.extra + r.gross.extra, total: a.total + r.gross.total }), { base: 0, extra: 0, total: 0 });
  const missing = rows.filter((r) => !r.pay.hourlyCents).length;

  return (
    <>
      <h1>Personalkosten</h1>
      <TeamTabs active="kosten" companyId={current.companyId} month={month} />
      <div className="row between" style={{ marginBottom: "1rem" }}>
        <Link className="btn small" href={q(shiftMonth(month, -1))}>← Zurück</Link>
        <strong>{MONTH_NAMES[mm - 1]} {y}</strong>
        <Link className="btn small" href={q(shiftMonth(month, 1))}>Weiter →</Link>
      </div>
      <p className="muted">Schätzung aus den gestempelten Stunden: Brutto, ohne Arbeitgeberanteile. {missing > 0 && <>Bei {missing} {missing === 1 ? "Person fehlt" : "Personen fehlt"} der Stundenlohn (unter <Link href={`/app/mitarbeiter?firma=${cid}`}>Mitarbeiter</Link>).</>}</p>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Person</th><th className="num">Stunden</th><th className="num">Stundenlohn</th><th className="num">Grundlohn</th><th className="num">Zuschläge</th><th className="num">Brutto</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.person.userId}>
                <td>
                  <Link href={`/app/mitarbeiter/${r.person.userId}?firma=${cid}`}>{r.person.name}</Link>
                  {r.pay.minijob && <span className="badge" style={{ marginLeft: ".5rem" }}>Minijob</span>}
                  {r.monthOver && <span className="badge warn" style={{ marginLeft: ".5rem" }} title={`Monatsgrenze ${euro(minijobMonthLimitCents(y))}`}>über Monatsgrenze</span>}
                  {r.yearOver && <span className="badge warn" style={{ marginLeft: ".5rem" }} title={`Seit Januar: ${euro(r.yearCents ?? 0)}`}>über Jahresgrenze</span>}
                  {!r.yearOver && r.yearCents !== null && r.yearNear && <span className="badge warn" style={{ marginLeft: ".5rem" }} title={`Seit Januar: ${euro(r.yearCents)}`}>nahe Jahresgrenze</span>}
                </td>
                <td className="num">{fmtMinutes(r.istMin)}</td>
                <td className="num">{r.pay.hourlyCents ? euro(r.pay.hourlyCents) : "–"}</td>
                <td className="num">{euro(r.gross.base)}</td>
                <td className="num">{euro(r.gross.extra)}</td>
                <td className="num"><strong>{euro(r.gross.total)}</strong></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th>Summe</th><td className="num">–</td><td className="num">–</td><td className="num">{euro(sum.base)}</td><td className="num">{euro(sum.extra)}</td><td className="num"><strong>{euro(sum.total)}</strong></td></tr></tfoot>
        </table>
      </div>
      <p className="row"><a className="btn" href={`/api/zeit/export?art=kosten&firma=${cid}&monat=${month}&person=alle`}>CSV Personalkosten</a></p>

      <section className="card" style={{ marginTop: "1.5rem" }}>
        <h2>Zuschläge</h2>
        <p className="muted hint">In Prozent vom Stundenlohn, für Nacht (23 bis 6 Uhr), Sonntag und Feiertag. Voreinstellung sind die steuerfreien Höchstsätze (25, 50, 125). Gilt Sonntag und Feiertag zugleich, zählt nur der höhere Satz. Tarif oder Vertrag können abweichen.</p>
        <ActionForm action={saveRulesAction} submit="Speichern">
          <input type="hidden" name="companyId" value={cid} />
          <label htmlFor="night">Nacht (%)</label>
          <input id="night" name="night" inputMode="numeric" required defaultValue={rules.nightPct} />
          <label htmlFor="sunday">Sonntag (%)</label>
          <input id="sunday" name="sunday" inputMode="numeric" required defaultValue={rules.sundayPct} />
          <label htmlFor="holiday">Feiertag (%)</label>
          <input id="holiday" name="holiday" inputMode="numeric" required defaultValue={rules.holidayPct} />
        </ActionForm>
      </section>
    </>
  );
}
