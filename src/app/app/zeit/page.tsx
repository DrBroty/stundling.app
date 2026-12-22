import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers, ROLE_LABEL } from "@/lib/roles";
import { getMemberships, listMembers } from "@/lib/service";
import { getRunning, listEntries, runState } from "@/lib/worktime";
import { netSeconds } from "@/lib/calc";
import { addDays, fmtMinutes, fmtTime, localDay, zonedToUtc } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { ManualFields } from "@/components/ManualFields";
import { Stempeluhr } from "@/components/Stempeluhr";
import { manualEntryAction } from "../../zeit-actions";
import { ZeitNav } from "./nav";

export const metadata = { title: "Stempeln" };
export const dynamic = "force-dynamic";

export default async function ZeitPage({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const now = new Date();
  const today = localDay(now);
  const data = await asUser(getPool(), user.id, async (c) => {
    const running = await getRunning(c, user.id);
    // Läuft eine Uhr, muss sie sich beenden lassen, auch wenn die Firma pausiert ist
    const { memberships, current } = running
      ? await getMemberships(c, user.id).then((ms) => ({ memberships: ms, current: ms.find((m) => m.companyId === running.companyId) ?? ms[0] }))
      : await pickCompany(c, user.id, firma);
    if (!current) return { memberships, current, running, entries: [], members: [] };
    const entries = await listEntries(c, current.companyId, user.id, zonedToUtc(today, "00:00")!, zonedToUtc(addDays(today, 1), "00:00")!);
    const members = canSeeMembers(current.role) ? await listMembers(c, current.companyId) : [];
    return { memberships, current, running, entries, members };
  });
  const { memberships, current, running, entries, members } = data;

  if (!current) {
    return <div className="status-box"><h1>Noch keine Firma</h1><p className="muted">Sie gehören noch zu keiner Firma. Nehmen Sie eine Einladung an oder legen Sie eine Firma an.</p><Link className="btn primary" href="/app">Zur Übersicht</Link></div>;
  }
  const total = entries.reduce((a, e) => a + netSeconds(e, now), 0) / 60;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-sub">{new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" }).format(now)}</p>
          <h1>Stempeln</h1>
        </div>
      </div>
      <ZeitNav active="stempeln" companyId={current.companyId} lead={canSeeMembers(current.role)} />
      {memberships.length > 1 && !running && (
        <nav className="seg company-switch" aria-label="Firma wählen">
          {memberships.map((m) => (
            <Link key={m.companyId} href={`/app/zeit?firma=${m.companyId}`} aria-current={m.companyId === current.companyId ? "page" : undefined}>{m.companyName}</Link>
          ))}
        </nav>
      )}
      <div className="grid">
        <div className="stack">
          <Stempeluhr
            userId={user.id}
            companyId={current.companyId}
            companyName={current.companyName}
            todayLabel={total > 0 ? `Heute bisher ${fmtMinutes(total)} gearbeitet.` : undefined}
            server={runState(running)}
            serverAt={now.toISOString()}
          />
        </div>

        <div className="stack">
          <section className="card">
            <div className="sec-head"><h2>Heute</h2><strong className="tnum">{fmtMinutes(total)}</strong></div>
            {entries.length === 0 ? <p className="muted">Noch nichts erfasst. Ihre Buchungen erscheinen hier, sobald Sie stempeln.</p> : (
              <ul className="list entry-list">
                {entries.map((e) => (
                  <li key={e.id}>
                    <span>
                      <strong className="when">{fmtTime(e.startedAt)} – {e.endedAt ? fmtTime(e.endedAt) : "läuft"}</strong>
                      <br /><span className="muted small">Pause {Math.round(e.breakSeconds / 60)} min · {fmtMinutes(netSeconds(e, now) / 60)}{e.source === "manual" && " · nachgetragen"}</span>
                    </span>
                    {e.endedAt && <Link className="btn small ghost" href={`/app/zeit/eintrag/${e.id}`}>Details<span className="sr-only"> zu {fmtTime(e.startedAt)} Uhr</span></Link>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <details className="disclosure" open={members.length > 0}>
            <summary>Zeit nachtragen<small>Stempeln vergessen?</small></summary>
            <div className="disclosure-body">
              <ActionForm action={manualEntryAction} submit="Eintrag speichern">
                <input type="hidden" name="companyId" value={current.companyId} />
                {members.length > 0 && (
                  <>
                    <label htmlFor="userId">Für</label>
                    <select id="userId" name="userId" defaultValue={user.id}>
                      {members.map((m) => <option key={m.userId} value={m.userId}>{m.name} ({ROLE_LABEL[m.role]})</option>)}
                    </select>
                  </>
                )}
                <ManualFields v={{ day: today, start: "08:00", end: "16:00", breakMinutes: 30, note: "" }} />
              </ActionForm>
            </div>
          </details>
        </div>
      </div>
    </>
  );
}
