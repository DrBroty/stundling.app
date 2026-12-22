import Link from "next/link";
import { notFound } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { requireOpen } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { getApproval } from "@/lib/approval";
import { getEntry, listAudit, snapText } from "@/lib/worktime";
import { netSeconds } from "@/lib/calc";
import { fmtDay, fmtMinutes, fmtTime, localDay } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { ManualFields } from "@/components/ManualFields";
import { cancelEntryAction, correctEntryAction } from "../../../../zeit-actions";
import { ZeitNav } from "../../nav";

export const metadata = { title: "Eintrag" };
export const dynamic = "force-dynamic";

const ACTION: Record<string, string> = { nachtrag: "Nachgetragen", korrektur: "Korrigiert", storno: "Storniert" };
const dt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

export default async function EintragPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const data = await asUser(getPool(), user.id, async (c) => {
    const entry = await getEntry(c, id);
    if (!entry) return null;
    await requireOpen(c, entry.companyId);
    const audit = await listAudit(c, id);
    const who = await c.query("select coalesce((select name from users where id = $1), (select name from former_people($2) where user_id = $1)) as name", [entry.userId, entry.companyId]);
    const role = (await getMemberships(c, user.id)).find((m) => m.companyId === entry.companyId)?.role;
    const locked = await getApproval(c, entry.companyId, entry.userId, localDay(entry.startedAt).slice(0, 7));
    return { entry, audit, who: (who.rows[0]?.name as string) ?? "", lead: !!role && canSeeMembers(role), locked };
  });
  if (!data) notFound();
  const { entry, audit, who, lead, locked } = data;
  const open = !entry.deletedAt && !locked;
  const editable = open && !!entry.endedAt;
  // Vergessene Uhr: Leitung und Inhaber dürfen sie für andere beenden
  const endable = open && !entry.endedAt && lead && entry.userId !== user.id;
  const nowDate = new Date();

  return (
    <>
      <h1>Eintrag</h1>
      <ZeitNav active="monat" companyId={entry.companyId} lead={lead} />
      <div className="grid">
        <div className="stack">
        <section className="card">
          <h2>{fmtDay(localDay(entry.startedAt))}{entry.userId !== user.id && ` · ${who}`}</h2>
          <p>
            {fmtTime(entry.startedAt)} – {entry.endedAt ? fmtTime(entry.endedAt) : "läuft"} Uhr<br />
            Pause {Math.round(entry.breakSeconds / 60)} min · gearbeitet {fmtMinutes(netSeconds(entry, new Date()) / 60)}
            {entry.note && <><br />Notiz: {entry.note}</>}
            {entry.deletedAt && <><br /><strong>Storniert</strong></>}
          </p>
          {locked && <p className="warn">Dieser Monat ist freigegeben. Änderungen sind erst nach Aufheben der Freigabe möglich.</p>}
          <p><Link className="btn small" href={`/app/zeit/monat?firma=${entry.companyId}&person=${entry.userId}&monat=${localDay(entry.startedAt).slice(0, 7)}`}>Zur Monatsübersicht</Link></p>
        </section>

        <section className="card">
          <h2>Protokoll</h2>
          {audit.length === 0 && <p className="muted">Direkt gestempelt, keine Änderungen.</p>}
          <ul className="list">
            {audit.map((a) => (
              <li key={a.id}>
                <strong>{ACTION[a.action]}</strong> · {dt.format(a.createdAt)} · {a.actorName ?? "gelöschtes Konto"}
                <br /><span className="muted">Grund: {a.reason}</span>
                {a.before && <><br /><span className="muted">Vorher: {snapText(a.before)}</span></>}
                {a.after && <><br /><span className="muted">Nachher: {snapText(a.after)}</span></>}
              </li>
            ))}
          </ul>
        </section>
        </div>
        <div className="stack">
        {endable && (
          <section className="card">
            <h2>Laufende Uhr beenden</h2>
            <p className="muted">Bitte eintragen, wann {who} wirklich aufgehört hat. Die Änderung steht im Protokoll.</p>
            <ActionForm action={correctEntryAction} submit="Uhr beenden">
              <input type="hidden" name="entryId" value={entry.id} />
              <ManualFields v={{
                day: localDay(entry.startedAt), start: fmtTime(entry.startedAt), end: fmtTime(nowDate),
                breakMinutes: Math.round(entry.breakSeconds / 60), note: entry.note,
              }} />
            </ActionForm>
          </section>
        )}

        {editable && (
          <section className="card">
            <h2>Korrigieren</h2>
            <ActionForm action={correctEntryAction} submit="Korrektur speichern">
              <input type="hidden" name="entryId" value={entry.id} />
              <ManualFields v={{
                day: localDay(entry.startedAt), start: fmtTime(entry.startedAt), end: fmtTime(entry.endedAt!),
                breakMinutes: Math.round(entry.breakSeconds / 60), note: entry.note,
              }} />
            </ActionForm>
          </section>
        )}

        {editable && (
          <section className="card">
            <h2>Stornieren</h2>
            <p className="muted">Der Eintrag zählt dann nicht mehr. Er bleibt im Protokoll sichtbar.</p>
            <ActionForm action={cancelEntryAction} submit="Eintrag stornieren" hold="Eintrag stornieren">
              <input type="hidden" name="entryId" value={entry.id} />
              <label htmlFor="reason-c">Begründung (Pflicht)</label>
              <input id="reason-c" name="reason" required minLength={3} maxLength={500} />
            </ActionForm>
          </section>
        )}
        </div>
      </div>
    </>
  );
}
