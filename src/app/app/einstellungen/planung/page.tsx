import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadOf } from "@/lib/lead";
import { listLocations, listTemplates } from "@/lib/plan";
import { ActionForm } from "@/components/ActionForm";
import { SettingsHead } from "@/components/SettingsHead";
import { createTemplateAction, deleteTemplateAction } from "../../../plan-actions";

export const metadata = { title: "Planung" };
export const dynamic = "force-dynamic";

export default async function PlanungEinstellungen({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const current = await leadOf(c, user.id, sp.firma);
    return current ? { current, templates: await listTemplates(c, current.companyId), locations: await listLocations(c, current.companyId) } : null;
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app/einstellungen">Zurück</Link></p></div>;
  const { current, templates, locations } = data;
  const cid = current.companyId;
  const plan = (v: string) => `/app/plan?firma=${cid}&ansicht=${v}`;
  return (
    <div className="settings">
      <SettingsHead title="Planung" firma={cid} />
      <h2 className="settings-group">Schichtzeiten (Vorlagen)</h2>
      <section className="card">
        <ul className="list">
          {templates.map((t) => (
            <li key={t.id} className="row between">
              <span><strong>{t.name}</strong> <span className="muted">{t.start}–{t.end}, Pause {t.breakMinutes} min</span></span>
              <ActionForm action={deleteTemplateAction} submit="">
                <input type="hidden" name="companyId" value={cid} />
                <input type="hidden" name="id" value={t.id} />
                <button className="small danger">Löschen</button>
              </ActionForm>
            </li>
          ))}
          {templates.length === 0 && <li className="muted">Noch keine Vorlage.</li>}
        </ul>
        <ActionForm action={createTemplateAction} submit="Vorlage anlegen">
          <input type="hidden" name="companyId" value={cid} />
          <label htmlFor="t-name">Name (z. B. Frühschicht)</label>
          <input id="t-name" name="name" required maxLength={80} />
          <div className="two">
            <div><label htmlFor="t-start">Von</label><input id="t-start" name="start" type="time" required defaultValue="11:00" /></div>
            <div><label htmlFor="t-end">Bis</label><input id="t-end" name="end" type="time" required defaultValue="16:00" /></div>
          </div>
          <label htmlFor="t-break">Pause in Minuten</label>
          <input id="t-break" name="breakMinutes" type="number" min={0} max={600} defaultValue={30} required />
          {locations.length > 0 && (
            <>
              <label htmlFor="t-loc">Standort</label>
              <select id="t-loc" name="locationId" defaultValue=""><option value="">Ohne Standort</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
            </>
          )}
        </ActionForm>
      </section>

      <h2 className="settings-group">Weitere Planungs-Einstellungen</h2>
      <ul className="settings-list">
        {([
          ["Mindestbesetzung, Schließ- und Teamtage", "Wie viele Leute zu welcher Zeit da sein müssen", plan("besetzung")],
          ["Schichtmodelle", "Wiederkehrende Muster auf Personen anwenden", plan("modelle")],
          ["Standorte", "Filialen und Einrichtungen", plan("orte")],
          ["Bereiche & Kalender", "Bereiche mit Farben", `/app/einstellungen/bereiche?firma=${cid}`],
        ] as const).map(([t, s, href]) => (
          <li key={t}><Link href={href}><span className="settings-text"><strong>{t}</strong><small>{s}</small></span><span className="settings-go">›</span></Link></li>
        ))}
      </ul>
    </div>
  );
}
