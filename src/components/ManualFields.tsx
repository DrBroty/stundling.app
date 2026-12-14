/** Eingabefelder für Nachtragen und Korrigieren (Datum, Zeiten, Pause, Notiz, Begründung). */
export function ManualFields({ v }: {
  v: { day: string; start: string; end: string; breakMinutes: number; note: string };
}) {
  return (
    <>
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
      <p className="muted hint">Bis vor Von: Der Eintrag geht über Mitternacht (Nachtschicht).</p>
      <label htmlFor="breakMinutes">Pause in Minuten</label>
      <input id="breakMinutes" name="breakMinutes" type="number" min={0} max={600} step={1} inputMode="numeric" required defaultValue={v.breakMinutes} />
      <label htmlFor="note">Notiz (freiwillig)</label>
      <input id="note" name="note" maxLength={500} defaultValue={v.note} />
      <label htmlFor="reason">Begründung (Pflicht, kommt ins Protokoll)</label>
      <input id="reason" name="reason" required minLength={3} maxLength={500} placeholder="z. B. Stempeln vergessen" />
    </>
  );
}
