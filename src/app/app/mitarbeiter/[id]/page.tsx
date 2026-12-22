import Link from "next/link";
import { Icon } from "@/components/Icon";
import { notFound, redirect } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers, ROLE_LABEL } from "@/lib/roles";
import { getEmployment } from "@/lib/employment";
import { listLocationInfos, STATES } from "@/lib/company";
import { getSettings, loadMonth } from "@/lib/worktime";
import { QUAL_LABEL, type Qualification } from "@/lib/rules";
import { fmtDays, vacationBalance } from "@/lib/absence";
import { fmtDay, fmtMinutes, localDay } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { BOOKING_LABEL, listBookings } from "@/lib/balance";
import { getPay, euro, minijobMonthLimitCents, minijobYearLimitCents } from "@/lib/pay";
import { clearPinAction, resetPinAction } from "../../../terminal-actions";
import { listPins } from "@/lib/pin";
import { addBookingAction, saveEmploymentAction, savePayAction } from "../../../profile-actions";

export const metadata = { title: "Mitarbeiter" };
export const dynamic = "force-dynamic";

const dec = (n: number) => String(n).replace(".", ",");

export default async function Person({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { firma } = await searchParams;
  const year = Number(localDay(new Date()).slice(0, 4));
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await asUser(getPool(), user.id, async (c) => {
    const { current } = await pickCompany(c, user.id, firma);
    if (!current || !canSeeMembers(current.role)) return null;
    const e = await getEmployment(c, current.companyId, id, year);
    if (!e) return undefined;
    const locs = await listLocationInfos(c, current.companyId);
    return { current, e, locs, settings: await getSettings(c, current.companyId, id), pay: await getPay(c, current.companyId, id), bookings: await listBookings(c, current.companyId, id), pinSetAt: (await listPins(c, current.companyId)).get(id) ?? null, konto: (await loadMonth(c, current.companyId, id, localDay(new Date()).slice(0, 7)))?.overview.balanceMin ?? 0, b: await vacationBalance(c, current.companyId, id, year) };
  });
  if (data === null) redirect("/app");
  if (!data) notFound();
  const { current, e, locs, settings, b, pay, bookings, konto, pinSetAt } = data;
  const cid = current.companyId;
  const addr = [e.street, [e.zip, e.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <>
      <Link className="back-link" href={`/app/mitarbeiter?firma=${cid}`}><Icon name="chevron" />Alle Mitarbeiter</Link>
      <h1>{e.name}</h1>
      <p className="muted row" style={{ gap: ".5rem" }}>{e.email}<span className="badge">{ROLE_LABEL[e.role]}</span></p>
      <div className="cards-two">
        <section className="card">
          <h2>Persönliche Daten</h2>
          <p className="muted hint">Trägt die Person selbst im Konto ein. Hier nur lesbar.</p>
          <ul className="list">
            <li><span className="muted">Anschrift</span><br />{addr || "–"}</li>
            <li><span className="muted">Telefon</span><br />{e.phone || "–"}</li>
            <li><span className="muted">Geburtsdatum</span><br />{e.birthday ? fmtDay(e.birthday) : "–"}</li>
          </ul>
        </section>

        <section className="card">
          <h2>Vertrag und Urlaub</h2>
          <p className="muted hint">Urlaub {year}: {fmtDays(b.remaining)} frei ({fmtDays(b.taken)} genommen, {fmtDays(b.planned)} beantragt).</p>
          <ActionForm action={saveEmploymentAction} submit="Speichern">
            <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={e.userId} /><input type="hidden" name="year" value={year} />
            <label htmlFor="weeklyHours">Wochenstunden</label>
            <input id="weeklyHours" name="weeklyHours" inputMode="decimal" required defaultValue={dec(e.weeklyMinutes / 60)} />
            <p className="muted hint">Gilt für alle Monate, die noch nicht freigegeben sind. Vor einem neuen Vertrag die alten Monate freigeben, dann bleiben sie unverändert.</p>
            <label htmlFor="prepHours">Verfügungszeit pro Woche (Vor-/Nachbereitung, Stunden)</label>
            <input id="prepHours" name="prepHours" inputMode="decimal" defaultValue={dec(e.prepMinutes / 60)} />
            <p className="muted hint" style={{ margin: 0 }}>Zählt ohne Stempeln als gearbeitet, verteilt auf die Tage mit Soll. Z. B. 2,5 für mittelbare pädagogische Arbeit. 0 = keine.</p>
            <label htmlFor="vacationDays">Urlaubstage pro Jahr</label>
            <input id="vacationDays" name="vacationDays" inputMode="decimal" required defaultValue={dec(e.vacationDays)} />
            <label htmlFor="carryover">Resturlaub aus {year - 1} (Tage)</label>
            <input id="carryover" name="carryover" inputMode="decimal" defaultValue={dec(e.carryover)} />
            <label htmlFor="entryDate">Eintrittsdatum</label>
            <input id="entryDate" name="entryDate" type="date" defaultValue={e.entryDate ?? ""} />
            <label htmlFor="startDay">Zeiterfassung zählt ab</label>
            <input id="startDay" name="startDay" type="date" required defaultValue={settings?.startDay ?? localDay(new Date())} />
            <label htmlFor="balanceStartHours">Startsaldo Überstunden (Stunden)</label>
            <input id="balanceStartHours" name="balanceStartHours" inputMode="decimal" defaultValue={dec((e.balanceStartMinutes) / 60)} />
            <label htmlFor="personnelNo">Personalnummer</label>
            <input id="personnelNo" name="personnelNo" maxLength={40} defaultValue={e.personnelNo} />
            <label htmlFor="jobTitle">Position</label>
            <input id="jobTitle" name="jobTitle" maxLength={80} defaultValue={e.jobTitle} />
            {locs.length > 0 && (
              <>
                <label htmlFor="locationId">Standort (bestimmt die Feiertage)</label>
                <select id="locationId" name="locationId" defaultValue={e.locationId ?? ""}>
                  <option value="">Firmenstandort</option>
                  {locs.map((l) => <option key={l.id} value={l.id}>{l.name}{l.state ? ` (${STATES[l.state]})` : ""}</option>)}
                </select>
              </>
            )}
            <label htmlFor="qualification">Qualifikation (für Mindestbesetzung)</label>
            <select id="qualification" name="qualification" defaultValue={e.qualification}>
              {(Object.keys(QUAL_LABEL) as Qualification[]).map((k) => <option key={k} value={k}>{QUAL_LABEL[k]}</option>)}
            </select>
            <div className="days-check" style={{ marginTop: ".75rem" }}><label><input type="checkbox" name="springer" defaultChecked={e.springer} />Springer (springt ein, wenn die Besetzung nicht reicht)</label></div>
          </ActionForm>
        </section>

        <section className="card">
          <h2>Stundenkonto</h2>
          <p className="muted hint">Stand heute: <strong>{fmtMinutes(konto, true)}</strong>. Buchungen kann man nicht ändern oder löschen, Fehler werden mit einer Gegenbuchung korrigiert.</p>
          {bookings.length > 0 && (
            <ul className="list">
              {bookings.map((x) => <li key={x.id}><strong>{fmtMinutes(x.minutes, true)}</strong> · {BOOKING_LABEL[x.kind]} · {fmtDay(x.day)}{x.note && <> · {x.note}</>}{x.byName && <span className="muted"> ({x.byName})</span>}</li>)}
            </ul>
          )}
          <ActionForm action={addBookingAction} submit="Buchen">
            <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={e.userId} />
            <label htmlFor="b-kind">Art</label>
            <select id="b-kind" name="kind" defaultValue="auszahlung">
              <option value="auszahlung">Auszahlung (Stunden werden ausgezahlt)</option>
              <option value="abschluss">Jahresabschluss (Stunden verfallen oder werden gekappt)</option>
              <option value="korrektur">Korrektur (plus oder minus)</option>
            </select>
            <label htmlFor="b-hours">Stunden</label>
            <input id="b-hours" name="hours" inputMode="decimal" required placeholder="z. B. 12,5" />
            <p className="muted hint" style={{ margin: 0 }}>Bei Auszahlung und Jahresabschluss die Stunden positiv eingeben, sie werden abgezogen. Bei Korrektur mit Vorzeichen (−2 oder 2).</p>
            <label htmlFor="b-day">Datum</label>
            <input id="b-day" name="day" type="date" required defaultValue={localDay(new Date())} />
            <label htmlFor="b-note">Notiz (bei Korrektur Pflicht)</label>
            <input id="b-note" name="note" maxLength={300} />
          </ActionForm>
        </section>

        <section className="card">
          <h2>Stempel-PIN</h2>
          <p className="muted hint">Für das Stempeln am Tablet ohne Smartphone (nur, wenn das Terminal PIN erlaubt). {pinSetAt ? `PIN gesetzt am ${fmtDay(localDay(pinSetAt))}.` : "Noch keine PIN."} Die PIN ist sechsstellig, wird zufällig vergeben und erscheint nur einmal. Bitte persönlich übergeben.</p>
          <ActionForm action={resetPinAction} submit={pinSetAt ? "Neue PIN erzeugen" : "PIN erzeugen"}>
            <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={e.userId} />
          </ActionForm>
          {pinSetAt && (
            <ActionForm action={clearPinAction} submit="PIN löschen" quiet>
              <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={e.userId} />
            </ActionForm>
          )}
        </section>

        <section className="card">
          <h2>Lohn</h2>
          <p className="muted hint">Nur für Inhaber und Leitung sichtbar, die Person selbst sieht das nicht. Grundlage für die Personalkosten.</p>
          <ActionForm action={savePayAction} submit="Speichern">
            <input type="hidden" name="companyId" value={cid} /><input type="hidden" name="userId" value={e.userId} />
            <label htmlFor="hourly">Stundenlohn brutto (Euro)</label>
            <input id="hourly" name="hourly" inputMode="decimal" defaultValue={pay.hourlyCents ? dec(pay.hourlyCents / 100) : ""} placeholder="z. B. 15,50" />
            <div className="days-check" style={{ marginTop: ".75rem" }}><label><input type="checkbox" name="minijob" defaultChecked={pay.minijob} />Minijob (geringfügig beschäftigt)</label></div>
            <p className="muted hint" style={{ margin: 0 }}>Minijob-Grenze {year}: {euro(minijobMonthLimitCents(year))} im Monat, {euro(minijobYearLimitCents(year))} im Jahr. Stundling warnt in den Personalkosten.</p>
          </ActionForm>
        </section>
      </div>
      <p className="row">
        <Link className="btn" href={`/app/zeit/monat?firma=${cid}&person=${e.userId}`}>Monatsübersicht ansehen</Link>
        <Link className="btn" href={`/app/firma?firma=${cid}&ansicht=team`}>Rolle ändern oder entfernen</Link>
      </p>
    </>
  );
}
