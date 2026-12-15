import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { leadOf } from "@/lib/lead";
import { euro, getRules, minijobMonthLimitCents, minimumWage } from "@/lib/pay";
import { ActionForm } from "@/components/ActionForm";
import { SettingsHead } from "@/components/SettingsHead";
import { saveRulesAction } from "../../../profile-actions";

export const metadata = { title: "Abrechnung" };
export const dynamic = "force-dynamic";

export default async function AbrechnungEinstellungen({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const current = await leadOf(c, user.id, sp.firma);
    return current ? { current, rules: await getRules(c, current.companyId) } : null;
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app/einstellungen">Zurück</Link></p></div>;
  const { current, rules } = data;
  const cid = current.companyId;
  const year = new Date().getFullYear();
  return (
    <div className="settings">
      <SettingsHead title="Abrechnung" firma={cid} />
      <h2 className="settings-group">Zuschläge</h2>
      <section className="card">
        <p className="muted hint" style={{ marginTop: 0 }}>In Prozent vom Stundenlohn, für Nacht (23 bis 6 Uhr), Sonntag und Feiertag. Voreinstellung sind die steuerfreien Höchstsätze (25, 50, 125). Gilt Sonntag und Feiertag zugleich, zählt nur der höhere Satz. Tarif oder Vertrag können abweichen.</p>
        <ActionForm action={saveRulesAction} submit="Speichern">
          <input type="hidden" name="companyId" value={cid} />
          <label htmlFor="night">Nacht (%)</label>
          <input id="night" name="night" inputMode="numeric" required defaultValue={rules.nightPct} />
          <label htmlFor="sunday">Sonntag (%)</label>
          <input id="sunday" name="sunday" inputMode="numeric" required defaultValue={rules.sundayPct} />
          <label htmlFor="holiday">Feiertag (%)</label>
          <input id="holiday" name="holiday" inputMode="numeric" required defaultValue={rules.holidayPct} />
        </ActionForm>
      </section>

      <h2 className="settings-group">Mindestlohn und Minijob</h2>
      <section className="card">
        <dl className="kv">
          <div><dt>Gesetzlicher Mindestlohn {year}</dt><dd>{euro(Math.round(minimumWage(year) * 100))} pro Stunde</dd></div>
          <div><dt>Minijob-Grenze pro Monat</dt><dd>{euro(minijobMonthLimitCents(year))}</dd></div>
        </dl>
        <p className="muted hint">Die Werte kommen aus dem Gesetz und ändern sich mit dem Jahr. Den Stundenlohn und „Minijob“ stellst du je Person unter Team, Stammdaten ein.</p>
      </section>

      <h2 className="settings-group">Auswertung und Export</h2>
      <ul className="settings-list">
        {([
          ["Personalkosten", "Lohn je Person und Monat, Zuschläge, Quote", `/app/zeit/kosten?firma=${cid}`],
          ["Stammdaten", "Stundenlohn, Wochenstunden, Urlaubstage", `/app/mitarbeiter?firma=${cid}`],
        ] as const).map(([t, s, href]) => (
          <li key={t}><Link href={href}><span className="settings-text"><strong>{t}</strong><small>{s}</small></span><span className="settings-go">›</span></Link></li>
        ))}
      </ul>
    </div>
  );
}
