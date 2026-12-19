import Link from "next/link";
import { redirect } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { listCompanyAudit, snapText, verifyAudit } from "@/lib/worktime";
import { localDay, MONTH_NAMES, monthRange, shiftMonth } from "@/lib/time";
import { ZeitNav } from "../nav";
import { MonthNav } from "@/components/MonthNav";

export const metadata = { title: "Änderungsprotokoll" };
export const dynamic = "force-dynamic";

const ACTION: Record<string, string> = { nachtrag: "Nachgetragen", korrektur: "Korrigiert", storno: "Storniert" };

export default async function Protokoll({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : localDay(new Date()).slice(0, 7);
  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === sp.firma) ?? ms[0];
    if (!current || !canSeeMembers(current.role)) return null;
    return { current, rows: await listCompanyAudit(c, current.companyId, month), chain: await verifyAudit(c, current.companyId) };
  });
  if (!data) redirect("/app");
  const { current, rows, chain } = data;
  const q = (m: string) => `/app/zeit/protokoll?firma=${current.companyId}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const dt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
  return (
    <>
      <h1>Änderungsprotokoll</h1>
      <ZeitNav active="protokoll" companyId={current.companyId} lead />
      {chain.broken === 0
        ? <p className="ok">Protokoll unverändert: {chain.total} {chain.total === 1 ? "Eintrag" : "Einträge"}, die Prüfkette ist lückenlos.</p>
        : <p className="error" role="alert">Achtung: In {chain.broken} von {chain.total} Einträgen stimmt die Prüfkette nicht. Das Protokoll wurde nachträglich verändert.</p>}
      <div className="toolbar">
        <MonthNav prev={q(shiftMonth(month, -1))} next={q(shiftMonth(month, 1))} label={`${MONTH_NAMES[mm - 1]} ${y}`} />
      </div>
      {rows.length === 0 ? <div className="empty"><strong>Keine Änderungen in diesem Monat</strong><span>Nachträge, Korrekturen und Stornos erscheinen hier mit Begründung.</span></div> : (
        <div className="card tablewrap">
          <table>
            <thead><tr><th>Wann</th><th>Person</th><th>Was</th><th>Von</th><th>Grund</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{dt.format(a.createdAt)}</td>
                  <td><Link href={`/app/zeit/monat?firma=${current.companyId}&monat=${a.after ? String(a.after.startedAt).slice(0, 7) : month}`}>{a.userName}</Link></td>
                  <td>
                    <strong>{ACTION[a.action]}</strong>
                    {a.before && <><br /><span className="muted">Vorher: {snapText(a.before)}</span></>}
                    {a.after && <><br /><span className="muted">Nachher: {snapText(a.after)}</span></>}
                  </td>
                  <td>{a.actorName ?? "–"}</td>
                  <td>{a.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted hint">Jeder Eintrag enthält den Prüfwert des vorherigen. Wird einer geändert oder gelöscht, schlägt die Prüfung an.</p>
    </>
  );
}
