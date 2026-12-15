import type { Location, Person, Template } from "@/lib/plan";

export type ShiftValues = { day: string; start: string; end: string; breakMinutes: number; userId: string; locationId: string; title: string; note: string };

/** Eingabefelder für Schichten (anlegen und bearbeiten). */
export function ShiftFields({ v, people, locations, templates, areas }: { v: ShiftValues; people: Person[]; locations: Location[]; templates?: Template[]; areas?: string[] }) {
  return (
    <>
      {templates && templates.length > 0 && (
        <>
          <label htmlFor="templateId">Vorlage (setzt Zeiten, Pause und Standort)</label>
          <select id="templateId" name="templateId" defaultValue="">
            <option value="">Keine, Zeiten selbst eingeben</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.start}–{t.end})</option>)}
          </select>
        </>
      )}
      <label htmlFor="day">Datum</label>
      <input id="day" name="day" type="date" required defaultValue={v.day} />
      <div className="two">
        <div>
          <label htmlFor="start">Von</label>
          <input id="start" name="start" type="time" required defaultValue={v.start} />
        </div>
        <div>
          <label htmlFor="end">Bis</label>
          <input id="end" name="end" type="time" required defaultValue={v.end} />
        </div>
      </div>
      <p className="muted hint">Bis vor Von: Nachtschicht über Mitternacht.</p>
      <label htmlFor="breakMinutes">Pause in Minuten</label>
      <input id="breakMinutes" name="breakMinutes" type="number" min={0} max={600} inputMode="numeric" required defaultValue={v.breakMinutes} />
      <label htmlFor="userId">Person</label>
      <select id="userId" name="userId" defaultValue={v.userId}>
        <option value="">Offen (noch niemand)</option>
        {people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
      </select>
      {locations.length > 0 && (
        <>
          <label htmlFor="locationId">Standort</label>
          <select id="locationId" name="locationId" defaultValue={v.locationId}>
            <option value="">Ohne Standort</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </>
      )}
      <label htmlFor="title">Bereich oder Bezeichnung (z. B. Frühdienst)</label>
      <input id="title" name="title" maxLength={80} defaultValue={v.title} list={areas && areas.length > 0 ? "areas-list" : undefined} />
      {areas && areas.length > 0 && <datalist id="areas-list">{areas.map((a) => <option key={a} value={a}>{a}</option>)}</datalist>}
      <label htmlFor="note">Notiz (freiwillig)</label>
      <input id="note" name="note" maxLength={500} defaultValue={v.note} />
    </>
  );
}
