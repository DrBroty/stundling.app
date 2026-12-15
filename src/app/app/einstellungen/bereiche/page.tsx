import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadOf } from "@/lib/lead";
import { listAreas, TONE_LABEL } from "@/lib/areas";
import { ActionForm } from "@/components/ActionForm";
import { SettingsHead } from "@/components/SettingsHead";
import { createAreaAction, deleteAreaAction, setAreaToneAction } from "../../../bereiche-actions";

export const metadata = { title: "Bereiche" };
export const dynamic = "force-dynamic";

const CATEGORIES: [string, number][] = [["Reservierung", 1], ["Veranstaltung", 3], ["Termin", 4], ["Intern", 0], ["Sonstiges", 0], ["Urlaub, Abwesenheit", 2]];

export default async function Bereiche({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const current = await leadOf(c, user.id, sp.firma);
    return current ? { current, areas: await listAreas(c, current.companyId) } : null;
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app/einstellungen">Zurück</Link></p></div>;
  const { current, areas } = data;
  const cid = current.companyId;
  const toneOptions = TONE_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>);
  return (
    <div className="settings">
      <SettingsHead title="Bereiche & Kalender" firma={cid} />
      <h2 className="settings-group">{areas.length} {areas.length === 1 ? "Bereich" : "Bereiche"}</h2>
      <section className="card">
        <ul className="list">
          {areas.map((a) => (
            <li key={a.id} className="area-row">
              <span className={`area-swatch t${a.tone}`} aria-hidden="true" />
              <strong>{a.name}</strong>
              <ActionForm action={setAreaToneAction} submit="Farbe speichern" auto className="area-tone">
                <input type="hidden" name="companyId" value={cid} />
                <input type="hidden" name="id" value={a.id} />
                <select name="tone" defaultValue={a.tone} aria-label={`Farbe von ${a.name}`}>{toneOptions}</select>
              </ActionForm>
              <ActionForm action={deleteAreaAction} submit="Löschen" hold="Halten zum Löschen" quiet>
                <input type="hidden" name="companyId" value={cid} />
                <input type="hidden" name="id" value={a.id} />
              </ActionForm>
            </li>
          ))}
          {areas.length === 0 && <li className="muted">Noch kein Bereich.</li>}
        </ul>
        <ActionForm action={createAreaAction} submit="Hinzufügen">
          <input type="hidden" name="companyId" value={cid} />
          <label htmlFor="area-name">Neuer Bereich</label>
          <input id="area-name" name="name" maxLength={40} required placeholder="z. B. Service" />
          <label htmlFor="area-tone">Farbe</label>
          <select id="area-tone" name="tone" defaultValue={1}>{toneOptions}</select>
        </ActionForm>
        <p className="muted hint">Bereiche sind Filter im Dienstplan und geben den Schichten ihre Farbe. Eine Schicht gehört zum Bereich, wenn ihre Bezeichnung genauso heißt. Beim Anlegen einer Schicht werden die Bereiche vorgeschlagen.</p>
      </section>

      <h2 className="settings-group">Kalender-Kategorien</h2>
      <section className="card">
        <ul className="list">
          {CATEGORIES.map(([n, t]) => <li key={n} className="area-row"><span className={`area-swatch t${t}`} aria-hidden="true" /><span>{n}</span></li>)}
        </ul>
        <p className="muted hint">Farben der Eintragsarten im Kalender. Sie sind fest vorgegeben.</p>
      </section>
    </div>
  );
}
