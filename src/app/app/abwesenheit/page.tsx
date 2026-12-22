import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { listMembers } from "@/lib/service";
import { canSeeMembers } from "@/lib/roles";
import { ATTEST_LABEL, canCancelOwn, fmtDays, listAbsences, STATUS_LABEL, TYPE_LABEL, vacationBalance, type Attest } from "@/lib/absence";
import { fmtDay, localDay } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { cancelAbsenceAction, requestAbsenceAction, setAttestAction } from "../../absence-actions";
import { AbsenceNav } from "./nav";

export const metadata = { title: "Urlaub und Abwesenheit" };
export const dynamic = "force-dynamic";

export default async function Abwesenheit({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const today = localDay(new Date());
  const year = Number(today.slice(0, 4));
  const data = await asUser(getPool(), user.id, async (c) => {
    const { current } = await pickCompany(c, user.id, firma);
    if (!current) return null;
    const lead = canSeeMembers(current.role);
    return {
      current, lead,
      members: lead ? await listMembers(c, current.companyId) : [],
      balances: [await vacationBalance(c, current.companyId, user.id, year), await vacationBalance(c, current.companyId, user.id, year + 1)],
      mine: await listAbsences(c, current.companyId, { userId: user.id, limit: 60 }),
    };
  });
  if (!data) return <div className="card"><p>Sie gehören noch zu keiner Firma.</p></div>;
  const { current, lead, members, balances, mine } = data;
  const [b, next] = balances;
  const cid = current.companyId;
  const pickPerson = (id: string) =>
    lead ? (
      <>
        <label htmlFor={id}>Für wen?</label>
        <select id={id} name="userId" defaultValue={user.id}>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.userId === user.id ? "Für mich" : m.name}</option>)}
        </select>
      </>
    ) : null;

  return (
    <>
      <h1>Urlaub und Abwesenheit</h1>
      <AbsenceNav active="meine" companyId={cid} />

      <section className="card">
        <h2>Resturlaub {b.year}</h2>
        <div className="balance">
          <div className="rest"><strong>{fmtDays(b.remaining)}</strong><span>noch frei</span></div>
          <div><strong>{b.entitlement}</strong><span>Anspruch</span></div>
          <div><strong>{b.carryover}</strong><span>aus dem Vorjahr</span></div>
          {b.forfeited > 0 && <div><strong>{b.forfeited}</strong><span>verfallen</span></div>}
          <div><strong>{b.taken}</strong><span>genommen</span></div>
          <div><strong>{b.planned}</strong><span>beantragt</span></div>
        </div>
        <p className="muted hint">{year + 1}: {fmtDays(next.remaining)} frei. Gezählt werden Montag bis Freitag ohne Feiertage{" "}(Bundesland der Firma).</p>
      </section>

      <div className="cards-two">
        <section className="card">
          <h2>Urlaub oder Ausgleich beantragen</h2>
          <ActionForm action={requestAbsenceAction} submit="Antrag senden">
            <input type="hidden" name="companyId" value={cid} />
            {pickPerson("u-who")}
            <label htmlFor="u-type">Art</label>
            <select id="u-type" name="type" defaultValue="urlaub">
              <option value="urlaub">Urlaub</option>
              <option value="sonder">Sonderurlaub</option>
              <option value="ausgleich">Freizeitausgleich (Überstunden abbauen)</option>
            </select>
            <label htmlFor="u-from">Von</label>
            <input id="u-from" name="from" type="date" required defaultValue={today} />
            <label htmlFor="u-to">Bis (einschließlich)</label>
            <input id="u-to" name="to" type="date" required defaultValue={today} />
            <label htmlFor="u-note">Notiz (optional)</label>
            <input id="u-note" name="note" maxLength={500} />
          </ActionForm>
          {lead && <p className="muted hint">Für andere eingetragen gilt der Urlaub sofort als genehmigt.</p>}
        </section>

        <section className="card">
          <h2>Krank melden</h2>
          <ActionForm action={requestAbsenceAction} submit="Krankmeldung speichern">
            <input type="hidden" name="companyId" value={cid} />
            <input type="hidden" name="type" value="krank" />
            {pickPerson("k-who")}
            <label htmlFor="k-from">Erster Krankheitstag</label>
            <input id="k-from" name="from" type="date" required defaultValue={today} />
            <label htmlFor="k-to">Voraussichtlich bis</label>
            <input id="k-to" name="to" type="date" required defaultValue={today} />
            <label htmlFor="k-attest">Attest</label>
            <select id="k-attest" name="attest" defaultValue="keiner">
              {(Object.keys(ATTEST_LABEL) as Attest[]).map((a) => <option key={a} value={a}>{ATTEST_LABEL[a]}</option>)}
            </select>
            <label htmlFor="k-note">Notiz (optional, bitte keine Diagnose)</label>
            <input id="k-note" name="note" maxLength={500} />
          </ActionForm>
          <p className="muted hint">Das Attest geben Sie bitte persönlich oder per Post ab. Hier steht nur, ob es vorliegt. Die Leitung sieht „krank“, Kollegen nur „abwesend“. Krank im Urlaub: Mit Attest bekommen Sie die Urlaubstage zurück.</p>
        </section>
      </div>

      <section className="card">
        <h2>Meine Abwesenheiten</h2>
        {mine.length === 0 ? <p className="muted">Noch nichts eingetragen.</p> : (
          <ul className="list">
            {mine.map((a) => (
              <li key={a.id}>
                <div className="row between">
                  <span>
                    <strong>{TYPE_LABEL[a.type]}</strong> · {fmtDay(a.from)}{a.to !== a.from && ` – ${fmtDay(a.to)}`} · {fmtDays(a.days)}
                    {" "}<span className={`status-${a.status}`}>{STATUS_LABEL[a.status]}</span>
                  </span>
                  {a.to >= today && canCancelOwn(a, current.role, today) && (
                    <ActionForm action={cancelAbsenceAction} submit="">
                      <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="id" value={a.id} />
                      <button className="small danger">Stornieren</button>
                    </ActionForm>
                  )}
                </div>
                {a.type === "krank" && a.status === "gemeldet" && (
                  <div style={{ marginTop: ".5rem" }}><ActionForm action={setAttestAction} submit="" className="row">
                    <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="id" value={a.id} />
                    <select name="attest" defaultValue={a.attest} aria-label="Attest" style={{ width: "auto" }}>
                      {(Object.keys(ATTEST_LABEL) as Attest[]).map((k) => <option key={k} value={k}>{ATTEST_LABEL[k]}</option>)}
                    </select>
                    <button className="small">Attest-Hinweis speichern</button>
                  </ActionForm></div>
                )}
                {(a.note || a.decisionNote) && (
                  <p className="muted hint" style={{ margin: ".25rem 0 0" }}>
                    {a.note}{a.note && a.decisionNote && " · "}{a.decisionNote && `${a.decidedByName ?? "Leitung"}: ${a.decisionNote}`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
