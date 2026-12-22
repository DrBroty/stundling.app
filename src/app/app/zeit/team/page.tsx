import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships, listFormerMembers, listMembers } from "@/lib/service";
import { loadMonth, type MonthData } from "@/lib/worktime";
import { fmtMinutes, localDay, MONTH_NAMES, monthRange, shiftMonth } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { approveMonthAction } from "../../../zeit-actions";
import { TeamTabs } from "@/components/TeamTabs";
import { MonthNav } from "@/components/MonthNav";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : shiftMonth(localDay(now).slice(0, 7), -1); // Standard: Vormonat
  const range = monthRange(month)!;

  const data = await asUser(getPool(), user.id, async (c) => {
    const current = (await getMemberships(c, user.id)).find((m) => m.companyId === sp.firma) ?? (await getMemberships(c, user.id))[0];
    if (!current || !canSeeMembers(current.role)) return null;
    const members = [
      ...(await listMembers(c, current.companyId)).map((m) => ({ ...m, left: false })),
      ...(await listFormerMembers(c, current.companyId, range.first)).map((m) => ({ ...m, left: true })),
    ];
    const rows: { m: (typeof members)[number]; d: MonthData | null }[] = [];
    for (const m of members) rows.push({ m, d: await loadMonth(c, current.companyId, m.userId, month, now) });
    return { current, rows };
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, rows } = data;
  const monthEnded = range.last < localDay(now);
  const q = (m: string) => `/app/zeit/team?firma=${current.companyId}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const open = rows.filter((r) => r.d && !r.d.approval).length;

  return (
    <>
      <h1>Monatsfreigabe</h1>
      <TeamTabs active="freigabe" companyId={current.companyId} month={month} />
      <div className="toolbar">
        <MonthNav prev={q(shiftMonth(month, -1))} next={q(shiftMonth(month, 1))} label={`${MONTH_NAMES[mm - 1]} ${y}`} />
        <div className="push row">
          <a className="btn small" href={`/api/zeit/export?art=summen&firma=${current.companyId}&monat=${month}&person=alle`}><Icon name="download" size={18} />CSV Summen (Lohn)</a>
          <a className="btn small" href={`/api/zeit/export?art=csv&firma=${current.companyId}&monat=${month}&person=alle`}><Icon name="download" size={18} />CSV alle Einträge</a>
        </div>
      </div>
      <p className={open === 0 ? "ok" : "warn"} style={{ margin: "0 0 var(--s-4)" }}>{open === 0 ? "Alles freigegeben." : `${open} ${open === 1 ? "Person wartet" : "Personen warten"} auf Freigabe.`}{!monthEnded && " Freigabe ist erst nach Monatsende möglich."}</p>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Person</th><th className="num">Ist</th><th className="num">Soll</th><th className="num">Konto</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(({ m, d }) => (
              <tr key={m.userId}>
                <td>
                  <Link href={`/app/zeit/monat?firma=${current.companyId}&person=${m.userId}&monat=${month}`}>{m.name}</Link>
                  {m.left && <span className="badge" style={{ marginLeft: ".5rem" }}>Ausgeschieden</span>}
                  {d && d.findings.some((f) => f.severity === "verstoss") && <span className="badge warn" style={{ marginLeft: ".5rem" }} title="Arbeitszeitgesetz: siehe Monatsübersicht">{d.findings.filter((f) => f.severity === "verstoss").length} Verstoß</span>}
                  {d && d.entries.some((e) => e.timeFlag) && <span className="badge warn" style={{ marginLeft: ".5rem" }}>{d.entries.filter((e) => e.timeFlag).length} Hinweis</span>}
                </td>
                <td className="num">{d ? fmtMinutes(d.overview.istMin) : ""}</td>
                <td className="num">{d ? fmtMinutes(d.overview.sollMin) : ""}</td>
                <td className="num">{d ? fmtMinutes(d.overview.balanceMin, true) : ""}</td>
                <td>
                  {d?.approval ? <span className="badge ok">Freigegeben</span> : monthEnded && d ? (
                    <ActionForm action={approveMonthAction} submit="Freigeben">
                      <input type="hidden" name="companyId" value={current.companyId} />
                      <input type="hidden" name="userId" value={m.userId} />
                      <input type="hidden" name="month" value={month} />
                    </ActionForm>
                  ) : <span className="muted">offen</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted hint" style={{ marginTop: "var(--s-4)" }}>Weiter zu <Link href={`/app/mitarbeiter?firma=${current.companyId}`}>Stammdaten, Wochenstunden und Urlaub</Link>, zum <Link href={`/app/zeit/protokoll?firma=${current.companyId}`}>Änderungsprotokoll</Link> oder zu <Link href={`/app/firma?firma=${current.companyId}&ansicht=team`}>Zugängen und Rollen</Link>.</p>
    </>
  );
}
