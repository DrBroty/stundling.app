import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canChangeRole, canInvite, canRemove, canSeeMembers, ROLE_LABEL, type Role } from "@/lib/roles";
import { getMemberships, listInvitations, listMembers } from "@/lib/service";
import { loadMonth, type MonthData } from "@/lib/worktime";
import { fmtMinutes, localDay, MONTH_NAMES, monthRange, shiftMonth } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { approveMonthAction } from "../../../zeit-actions";
import { changeRoleAction, inviteAction, removeMemberAction, revokeInviteAction } from "../../../actions";
import { ZeitNav } from "../nav";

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
    const members = await listMembers(c, current.companyId);
    const rows: { m: (typeof members)[number]; d: MonthData | null }[] = [];
    for (const m of members) rows.push({ m, d: await loadMonth(c, current.companyId, m.userId, month, now) });
    const invites = await listInvitations(c, current.companyId);
    return { current, rows, members, invites };
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, rows, members, invites } = data;
  const monthEnded = range.last < localDay(now);
  const q = (m: string) => `/app/zeit/team?firma=${current.companyId}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const open = rows.filter((r) => r.d && !r.d.approval).length;

  return (
    <>
      <h1>Team</h1>
      <ZeitNav active="team" companyId={current.companyId} lead />
      <div className="row between" style={{ marginBottom: "1rem" }}>
        <Link className="btn small" href={q(shiftMonth(month, -1))}>← Zurück</Link>
        <strong>{MONTH_NAMES[mm - 1]} {y}</strong>
        <Link className="btn small" href={q(shiftMonth(month, 1))}>Weiter →</Link>
      </div>
      <p className="muted"><Link href={`/app/mitarbeiter?firma=${current.companyId}`}>Mitarbeiter-Stammdaten, Wochenstunden und Urlaub</Link> · <Link href={`/app/zeit/protokoll?firma=${current.companyId}`}>Änderungsprotokoll</Link></p>
      <p className="muted">{open === 0 ? "Alles freigegeben." : `${open} ${open === 1 ? "Person wartet" : "Personen warten"} auf Freigabe.`}{!monthEnded && " Freigabe ist erst nach Monatsende möglich."}</p>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Person</th><th className="num">Ist</th><th className="num">Soll</th><th className="num">Konto</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(({ m, d }) => (
              <tr key={m.userId}>
                <td>
                  <Link href={`/app/zeit/monat?firma=${current.companyId}&person=${m.userId}&monat=${month}`}>{m.name}</Link>
                  {d && d.findings.some((f) => f.severity === "verstoss") && <span className="badge warn" style={{ marginLeft: ".5rem" }} title="Arbeitszeitgesetz: siehe Monatsübersicht">{d.findings.filter((f) => f.severity === "verstoss").length} Verstoß</span>}
                  {d && d.entries.some((e) => e.timeFlag) && <span className="badge warn" style={{ marginLeft: ".5rem" }}>{d.entries.filter((e) => e.timeFlag).length} Hinweis</span>}
                </td>
                <td className="num">{d ? fmtMinutes(d.overview.istMin) : ""}</td>
                <td className="num">{d ? fmtMinutes(d.overview.sollMin) : ""}</td>
                <td className="num">{d ? fmtMinutes(d.overview.balanceMin, true) : ""}</td>
                <td>
                  {d?.approval ? <span className="badge">Freigegeben</span> : monthEnded && d ? (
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
      <div className="row">
        <a className="btn" href={`/api/zeit/export?art=summen&firma=${current.companyId}&monat=${month}&person=alle`}>CSV Summen (Lohn)</a>
        <a className="btn" href={`/api/zeit/export?art=csv&firma=${current.companyId}&monat=${month}&person=alle`}>CSV alle Einträge</a>
      </div>
      <h2 style={{ marginTop: "2rem" }}>Personen</h2>
      <div className="grid">
        {(
          <section className="card">
            <h2>Mitglieder</h2>
            <ul className="list">
              {members.map((m) => (
                <li key={m.userId} className="row between">
                  <span>{m.name}<br /><span className="muted">{m.email}</span></span>
                  <span className="row">
                    {canChangeRole(current.role) ? (
                      <form action={changeRoleAction} className="row">
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <select name="role" defaultValue={m.role} aria-label={`Rolle von ${m.name}`}>
                          {(["owner", "manager", "employee"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        <button className="small">Ändern</button>
                      </form>
                    ) : <span className="badge">{ROLE_LABEL[m.role]}</span>}
                    {m.userId !== user.id && canRemove(current.role, m.role) && (
                      <form action={removeMemberAction}>
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <button className="small danger">Entfernen</button>
                      </form>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {canInvite(current.role, "employee") && (
          <section className="card">
            <h2>Person einladen</h2>
            <ActionForm action={inviteAction} submit="Einladung erstellen">
              <input type="hidden" name="companyId" value={current.companyId} />
              <label htmlFor="inv-email">E-Mail</label>
              <input id="inv-email" name="email" type="email" required />
              <label htmlFor="inv-role">Rolle</label>
              <select id="inv-role" name="role" defaultValue="employee">
                <option value="employee">{ROLE_LABEL.employee}</option>
                {canInvite(current.role, "manager") && <option value="manager">{ROLE_LABEL.manager}</option>}
              </select>
            </ActionForm>
            <p className="muted">E-Mail-Versand folgt. Bis dahin den Link selbst weitergeben (7 Tage gültig).</p>
            {invites.length > 0 && (
              <>
                <h2 style={{ marginTop: "1rem" }}>Offene Einladungen</h2>
                <ul className="list">
                  {invites.map((i) => (
                    <li key={i.id} className="row between">
                      <span>{i.email} <span className="badge">{ROLE_LABEL[i.role]}</span></span>
                      <form action={revokeInviteAction}>
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="id" value={i.id} />
                        <button className="small danger">Zurückziehen</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

      </div>
    </>
  );
}
