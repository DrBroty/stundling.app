import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers, ROLE_LABEL } from "@/lib/roles";
import { getMemberships, listMembers } from "@/lib/service";
import { getRunning, listEntries } from "@/lib/worktime";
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
    const memberships = await getMemberships(c, user.id);
    const running = await getRunning(c, user.id);
    const current = memberships.find((m) => m.companyId === (running?.companyId ?? firma)) ?? memberships[0];
    if (!current) return { memberships, current, running, entries: [], members: [] };
    const entries = await listEntries(c, current.companyId, user.id, zonedToUtc(today, "00:00")!, zonedToUtc(addDays(today, 1), "00:00")!);
    const members = canSeeMembers(current.role) ? await listMembers(c, current.companyId) : [];
    return { memberships, current, running, entries, members };
  });
  const { memberships, current, running, entries, members } = data;

  if (!current) {
    return <div className="card"><p>Sie gehören noch zu keiner Firma. <Link href="/app">Zur Übersicht</Link></p></div>;
  }
  const total = entries.reduce((a, e) => a + netSeconds(e, now), 0) / 60;

  return (
    <>
      <h1>Zeiterfassung</h1>
      <ZeitNav active="stempeln" companyId={current.companyId} lead={canSeeMembers(current.role)} />
      {memberships.length > 1 && !running && (
        <nav className="row" aria-label="Firma wählen" style={{ marginBottom: "1rem" }}>
          {memberships.map((m) => (
            <Link key={m.companyId} className="btn small" href={`/app/zeit?firma=${m.companyId}`} aria-current={m.companyId === current.companyId}>{m.companyName}</Link>
          ))}
        </nav>
      )}
      <div className="grid">
        <div className="stack">
        <Stempeluhr
          userId={user.id}
          companyId={current.companyId}
          companyName={current.companyName}
          server={running ? {
            id: running.id, companyId: running.companyId, startedAt: running.startedAt.toISOString(),
            breakStartedAt: running.breakStartedAt?.toISOString() ?? null, breakSeconds: running.breakSeconds,
          } : null}
        />

        <section className="card">
          <h2>Heute · {fmtMinutes(total)}</h2>
          {entries.length === 0 && <p className="muted">Noch nichts erfasst.</p>}
          <ul className="list">
            {entries.map((e) => (
              <li key={e.id} className="row between">
                <span>
                  {fmtTime(e.startedAt)} – {e.endedAt ? fmtTime(e.endedAt) : "läuft"}
                  <br /><span className="muted">Pause {Math.round(e.breakSeconds / 60)} min · {fmtMinutes(netSeconds(e, now) / 60)}{e.source === "manual" && " · nachgetragen"}</span>
                </span>
                {e.endedAt && <Link className="btn small" href={`/app/zeit/eintrag/${e.id}`}>Details</Link>}
              </li>
            ))}
          </ul>
        </section>
        </div>

        <section className="card">
          <h2>Nachtragen</h2>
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
        </section>
      </div>
    </>
  );
}
