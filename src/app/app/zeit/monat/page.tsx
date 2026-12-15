import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships, listMembers } from "@/lib/service";
import { freeDays } from "@/lib/absence";
import { monthChecks, getSettings, listEntries, listEntriesSince } from "@/lib/worktime";
import { getApproval } from "@/lib/approval";
import { currentMonthHash, listSignatures } from "@/lib/signature";
import { SignaturePad } from "@/components/SignaturePad";
import { SignatureView } from "@/components/SignatureView";
import { overview } from "@/lib/calc";
import { fmtDay, fmtMinutes, fmtTime, localDay, MONTH_NAMES, monthRange, shiftMonth, WEEKDAY_SHORT, weekday, zonedToUtc, addDays } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { approveMonthAction, revokeApprovalAction, saveSettingsAction, signMonthAction } from "../../../zeit-actions";
import { ZeitNav } from "../nav";

export const metadata = { title: "Monatsübersicht" };
export const dynamic = "force-dynamic";

export default async function MonatPage({ searchParams }: { searchParams: Promise<{ firma?: string; person?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : localDay(now).slice(0, 7);
  const range = monthRange(month)!;

  const data = await asUser(getPool(), user.id, async (c) => {
    const memberships = await getMemberships(c, user.id);
    const current = memberships.find((m) => m.companyId === sp.firma) ?? memberships[0];
    if (!current) return null;
    const isLead = canSeeMembers(current.role);
    const members = isLead ? await listMembers(c, current.companyId) : [];
    const target = (isLead && members.find((m) => m.userId === sp.person)) || members.find((m) => m.userId === user.id);
    const targetId = target?.userId ?? user.id;
    const settings = await getSettings(c, current.companyId, targetId);
    if (!settings) return null;
    const since = await listEntriesSince(c, current.companyId, targetId, settings.startDay < range.first ? settings.startDay : range.first);
    const inMonth = await listEntries(c, current.companyId, targetId, zonedToUtc(range.first, "00:00")!, zonedToUtc(addDays(range.last, 1), "00:00")!);
    const approval = await getApproval(c, current.companyId, targetId, month);
    const signatures = await listSignatures(c, current.companyId, targetId, month, await currentMonthHash(c, current.companyId, targetId, month));
    const free = await freeDays(c, current.companyId, targetId, settings.startDay < range.first ? settings.startDay : range.first, range.last);
    const checks = await monthChecks(c, current.companyId, targetId, range);
    return { checks, signatures, current, isLead, members, targetId, targetName: target?.name ?? user.name, settings, since, inMonth, approval, free };
  });
  if (!data) return <div className="card"><p>Keine Daten. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, isLead, members, targetId, targetName, settings, since, inMonth, approval, signatures, free, checks } = data;
  const monthEnded = range.last < localDay(now);
  const exp = (art: string, person = targetId) => `/api/zeit/export?art=${art}&firma=${current.companyId}&monat=${month}&person=${person}`;

  const o = overview({ month: range, entries: since, settings, now, freeDays: free });
  const q = (m: string) => `/app/zeit/monat?firma=${current.companyId}&person=${targetId}&monat=${m}`;
  const [y, mm] = month.split("-").map(Number);
  const byDay = new Map<string, typeof inMonth>();
  for (const e of inMonth) {
    const d = localDay(e.startedAt);
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }

  return (
    <>
      <h1>Monatsübersicht</h1>
      <ZeitNav active="monat" companyId={current.companyId} lead={isLead} />

      <div className="row between" style={{ marginBottom: "1rem" }}>
        <Link className="btn small" href={q(shiftMonth(month, -1))} aria-label="Vormonat">← Zurück</Link>
        <strong>{MONTH_NAMES[mm - 1]} {y}</strong>
        <Link className="btn small" href={q(shiftMonth(month, 1))} aria-label="Folgemonat">Weiter →</Link>
      </div>

      {isLead && (
        <form method="get" className="row" style={{ marginBottom: "1rem" }}>
          <input type="hidden" name="firma" value={current.companyId} />
          <input type="hidden" name="monat" value={month} />
          <label htmlFor="person" style={{ margin: 0 }}>Person</label>
          <select id="person" name="person" defaultValue={targetId}>
            {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </select>
          <button className="small">Anzeigen</button>
        </form>
      )}
      {targetId !== user.id && <p className="muted">Ansicht für {targetName}</p>}

      <div className="stats">
        <div className="card"><span className="muted">Ist</span><strong>{fmtMinutes(o.istMin)}</strong></div>
        <div className="card"><span className="muted">Soll</span><strong>{fmtMinutes(o.sollMin)}</strong></div>
        <div className="card"><span className="muted">Differenz</span><strong>{fmtMinutes(o.diffMin, true)}</strong></div>
        <div className="card"><span className="muted">Überstundenkonto</span><strong>{fmtMinutes(o.balanceMin, true)}</strong></div>
      </div>
      <p className="muted hint">
        Soll: {fmtMinutes(settings.weeklyMinutes)} pro Woche, Mo–Fr, ab {fmtDay(settings.startDay)}{!!settings.prepMinutes && <>. Verfügungszeit {fmtMinutes(settings.prepMinutes)} pro Woche ist im Ist enthalten</>}
        {settings.balanceStartMinutes !== 0 && <>, Startsaldo {fmtMinutes(settings.balanceStartMinutes, true)}</>}{!!settings.adjustments?.length && <>, Buchungen (Auszahlung, Korrektur) zusammen {fmtMinutes(settings.adjustments.reduce((a, x) => a + x.minutes, 0), true)}</>}.
      </p>

      <section className="card" aria-labelledby="arbzg-h">
        <h2 id="arbzg-h">Arbeitszeitgesetz</h2>
        {checks.findings.length === 0 ? <p className="muted" style={{ margin: 0 }}>Keine Auffälligkeiten (Tageshöchstzeit, Pausen, Ruhezeit).</p> : (
          <ul className="list">
            {checks.findings.map((f, i) => (
              <li key={i}><span className={`badge${f.severity === "verstoss" ? " warn" : ""}`}>{f.severity === "verstoss" ? "Verstoß" : "Hinweis"}</span>{" "}
                <strong>{fmtDay(f.day)}</strong> · {f.rule}<br /><span className="muted">{f.text}</span></li>
            ))}
          </ul>
        )}
        {(checks.surcharge.nightMin > 0 || checks.surcharge.sundayMin > 0 || checks.surcharge.holidayMin > 0) && (
          <p className="muted hint">Zuschlags-Stunden: Nacht {fmtMinutes(checks.surcharge.nightMin)} · Sonntag {fmtMinutes(checks.surcharge.sundayMin)} · Feiertag {fmtMinutes(checks.surcharge.holidayMin)}. Die Höhe der Zuschläge regeln Tarif oder Vertrag.</p>
        )}
        <p className="muted hint">Hinweis-Werkzeug, keine Rechtsberatung.</p>
      </section>

      <div className="card tablewrap">
        <table>
          <thead><tr><th>Tag</th><th>Zeiten</th><th className="num">Ist</th><th className="num col-soll">Soll</th></tr></thead>
          <tbody>
            {o.days.map((d) => {
              const es = byDay.get(d.day) ?? [];
              const wd = weekday(d.day);
              return (
                <tr key={d.day} className={wd === 0 || wd === 6 ? "weekend" : undefined}>
                  <td>{WEEKDAY_SHORT[wd]} {d.day.slice(8)}.</td>
                  <td>
                    {d.label && <span className="badge">{d.label}</span>}
                    {es.map((e) => (
                      <div key={e.id}>
                        {e.endedAt
                          ? <Link href={`/app/zeit/eintrag/${e.id}`}>{fmtTime(e.startedAt)}–{fmtTime(e.endedAt)}</Link>
                          : <span>{fmtTime(e.startedAt)}– läuft</span>}
                        {e.breakSeconds > 0 && <span className="muted"> · {Math.round(e.breakSeconds / 60)} min Pause</span>}
                        {e.source === "manual" && <span className="muted"> · nachgetragen</span>}
                        {e.timeFlag && <span className="badge warn" style={{ marginLeft: ".4rem" }} title="Die Gerätezeit wich vom Server ab oder die Uhr wurde zurückgestellt. Bitte prüfen.">Zeit unsicher</span>}
                        {e.offline && !e.timeFlag && <span className="muted" title="Ohne Verbindung gestempelt"> · offline</span>}
                      </div>
                    ))}
                  </td>
                  <td className="num">{d.istMin ? fmtMinutes(d.istMin) : ""}</td>
                  <td className="num col-soll">{d.sollMin ? fmtMinutes(d.sollMin) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid">
        <section className="card">
          <h2>Freigabe</h2>
          {approval ? (
            <p style={{ margin: 0 }}><span className="badge ok">Freigegeben</span> am {new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium" }).format(approval.approvedAt)}{approval.approvedByName && <> von {approval.approvedByName}</>}. Der Monat ist gesperrt.</p>
          ) : <p className="muted" style={{ margin: 0 }}><span className="badge">Offen</span> Noch nicht freigegeben.</p>}
          {isLead && approval && (
            <ActionForm action={revokeApprovalAction} submit="Freigabe aufheben" hold="Freigabe aufheben">
              <input type="hidden" name="companyId" value={current.companyId} />
              <input type="hidden" name="userId" value={targetId} />
              <input type="hidden" name="month" value={month} />
              <label htmlFor="reason-r">Begründung (Pflicht)</label>
              <input id="reason-r" name="reason" required minLength={3} maxLength={500} />
            </ActionForm>
          )}
          {isLead && !approval && monthEnded && (
            <ActionForm action={approveMonthAction} submit="Monat freigeben">
              <input type="hidden" name="companyId" value={current.companyId} />
              <input type="hidden" name="userId" value={targetId} />
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          )}
          {isLead && !approval && !monthEnded && <p className="muted hint">Freigabe ist ab dem Monatsende möglich.</p>}
        </section>
        <section className="card">
          <h2>Herunterladen</h2>
          <div className="row">
            <a className="btn" href={exp("pdf")}>PDF-Monatsnachweis</a>
            <a className="btn" href={exp("csv")}>CSV Einträge</a>
          </div>
          {isLead && (
            <div className="row" style={{ marginTop: ".5rem" }}>
              <a className="btn" href={exp("csv", "alle")}>CSV alle Personen</a>
              <a className="btn" href={exp("summen", "alle")}>CSV Summen (Lohn)</a>
            </div>
          )}
        </section>
      </div>


      <section className="card">
        <h2>Unterschriften</h2>
        <p className="muted hint" style={{ marginTop: 0 }}>Möglich nach Monatsende. Ändert sich danach ein Eintrag, werden die Unterschriften ungültig.</p>
        <div className="sig-grid">
          {([["employee", "Mitarbeiter"], ["lead", "Leitung"]] as const).map(([role, label]) => {
            const sig = signatures.find((x) => x.role === role);
            const mayEmployee = role === "employee" && targetId === user.id;
            const mayLead = role === "lead" && isLead && (targetId !== user.id || current.role === "owner");
            return (
              <div key={role}>
                <strong>{label}</strong>
                {sig && sig.valid && (
                  <>
                    <SignatureView strokes={sig.strokes} label={`Unterschrift ${label}`} />
                    <p className="muted hint">{sig.signerName ?? "Unterschrieben"}, {fmtDay(localDay(sig.signedAt))}</p>
                  </>
                )}
                {sig && !sig.valid && <p className="warn">Ungültig: Einträge wurden nach der Unterschrift geändert.</p>}
                {(!sig || !sig.valid) && (mayEmployee || mayLead) && monthEnded && (
                  <ActionForm action={signMonthAction} submit="Unterschreiben">
                    <input type="hidden" name="companyId" value={current.companyId} />
                    <input type="hidden" name="userId" value={targetId} />
                    <input type="hidden" name="month" value={month} />
                    <input type="hidden" name="role" value={role} />
                    <SignaturePad />
                  </ActionForm>
                )}
                {!sig && !((mayEmployee || mayLead) && monthEnded) && <p className="muted hint">Noch nicht unterschrieben.</p>}
              </div>
            );
          })}
        </div>
      </section>

      {isLead && (
        <section className="card">
          <h2>Soll für {targetName}</h2>
          <ActionForm action={saveSettingsAction} submit="Speichern">
            <input type="hidden" name="companyId" value={current.companyId} />
            <input type="hidden" name="userId" value={targetId} />
            <label htmlFor="weeklyHours">Wochenstunden</label>
            <input id="weeklyHours" name="weeklyHours" inputMode="decimal" required defaultValue={String(settings.weeklyMinutes / 60).replace(".", ",")} />
            <label htmlFor="startDay">Zählt ab Datum</label>
            <input id="startDay" name="startDay" type="date" required defaultValue={settings.startDay} />
            <label htmlFor="balanceStartHours">Startsaldo in Stunden (Überstunden bis dahin)</label>
            <input id="balanceStartHours" name="balanceStartHours" inputMode="decimal" defaultValue={String(settings.balanceStartMinutes / 60).replace(".", ",")} />
          </ActionForm>
        </section>
      )}
    </>
  );
}
