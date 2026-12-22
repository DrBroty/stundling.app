import Link from "next/link";
import { redirect } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers, ROLE_LABEL } from "@/lib/roles";
import { getMemberships, listFormerMembers, listMembers } from "@/lib/service";
import { getEmployment } from "@/lib/employment";
import { fmtDays, vacationBalance } from "@/lib/absence";
import { fmtDay, fmtMinutes, localDay } from "@/lib/time";
import { getCarryoverExpiry } from "@/lib/balance";
import { ActionForm } from "@/components/ActionForm";
import { saveExpiryAction } from "../../profile-actions";

export const metadata = { title: "Mitarbeiter" };
export const dynamic = "force-dynamic";

export default async function Mitarbeiter({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const year = Number(localDay(new Date()).slice(0, 4));
  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === firma) ?? ms[0];
    if (!current || !canSeeMembers(current.role)) return null;
    const members = await listMembers(c, current.companyId);
    const rows = [];
    for (const m of members) rows.push({ e: (await getEmployment(c, current.companyId, m.userId, year))!, b: await vacationBalance(c, current.companyId, m.userId, year) });
    return { current, rows, former: await listFormerMembers(c, current.companyId), expiry: await getCarryoverExpiry(c, current.companyId) };
  });
  if (!data) redirect("/app");
  const { current, rows, former, expiry } = data;
  return (
    <>
      <h1>Mitarbeiter</h1>
      <p className="muted" style={{ maxWidth: "60ch" }}>{current.companyName} · Stammdaten, Wochenstunden und Urlaub. Einladen und Rollen ändern Sie unter <Link href={`/app/zeit/team?firma=${current.companyId}`}>Team</Link>.</p>
      <div className="card tablewrap">
        <table>
          <thead><tr><th>Name</th><th>Rolle</th><th className="num">Woche</th><th className="num">Urlaub {year}</th><th>Eintritt</th></tr></thead>
          <tbody>
            {rows.map(({ e, b }) => (
              <tr key={e.userId}>
                <td><Link href={`/app/mitarbeiter/${e.userId}?firma=${current.companyId}`}>{e.name}</Link>{e.jobTitle && <span className="muted"><br />{e.jobTitle}</span>}</td>
                <td>{ROLE_LABEL[e.role]}</td>
                <td className="num">{fmtMinutes(e.weeklyMinutes)}</td>
                <td className="num">{fmtDays(b.remaining)} frei</td>
                <td>{e.entryDate ? fmtDay(e.entryDate) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {former.length > 0 && (
        <section className="card" style={{ marginTop: "1.5rem" }}>
          <h2>Ausgeschieden</h2>
          <p className="muted hint">Arbeitszeitnachweise müssen Sie zwei Jahre aufbewahren (§ 16 ArbZG). Sie bleiben hier abrufbar.</p>
          <ul className="list">
            {former.map((f) => (
              <li key={f.userId} className="row between">
                <span>{f.name}<br /><span className="muted">bis {fmtDay(localDay(f.leftAt))}</span></span>
                <Link className="btn small" href={`/app/zeit/monat?firma=${current.companyId}&person=${f.userId}&monat=${localDay(f.leftAt).slice(0, 7)}`}>Zeiten ansehen</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" style={{ marginTop: "1.5rem" }}>
        <h2>Resturlaub aus dem Vorjahr</h2>
        <p className="muted hint">Bis zu diesem Tag muss der Übertrag genommen sein, danach verfällt er. Gesetzlich ist das der 31. März (§ 7 BUrlG), aber nur, wenn Sie Ihre Leute vorher in Textform auf den Verfall hingewiesen haben. Sonst verfällt der Urlaub nicht.</p>
        <ActionForm action={saveExpiryAction} submit="Speichern">
          <input type="hidden" name="companyId" value={current.companyId} />
          <div className="two" style={{ maxWidth: "22rem" }}>
            <div><label htmlFor="ex-day">Tag</label><input id="ex-day" name="dayOfMonth" inputMode="numeric" defaultValue={expiry ? Number(expiry.slice(3)) : 31} /></div>
            <div><label htmlFor="ex-month">Monat (1 bis 12)</label><input id="ex-month" name="month" inputMode="numeric" defaultValue={expiry ? Number(expiry.slice(0, 2)) : 3} /></div>
          </div>
          <div className="days-check" style={{ marginTop: ".75rem" }}><label><input type="checkbox" name="never" defaultChecked={expiry === ""} />Verfällt nie</label></div>
        </ActionForm>
      </section>
    </>
  );
}
