import { notFound, redirect } from "next/navigation";
import { isDemoMode, urls } from "@/lib/hosts";
import { demoLoginAction } from "./demo-actions";
import "./demo.css";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Demo", description: "Stundling ausprobieren, ohne Anmeldung. Erfundene Daten einer Kita.", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Demo({ searchParams }: { searchParams: Promise<{ fehler?: string }> }) {
  if (!isDemoMode()) {
    const u = urls();
    if (u.demo !== `${u.app}/demo`) redirect(u.demo);
    notFound();
  }
  const { fehler } = await searchParams;
  return (
    <div className="demo-page">
      <h1>Stundling ausprobieren</h1>
      <p className="lead">Kita Sonnenkäfer mit erfundenen Daten. Sie brauchen keine Anmeldung. Wählen Sie eine Rolle.</p>
      {fehler && <p className="error" role="alert">Das hat gerade nicht geklappt. Bitte in einer Minute noch einmal versuchen.</p>}
      <div className="demo-choice">
        <section className="card">
          <h2>Als Leitung</h2>
          <p className="muted">Anja Berger leitet die Kita.</p>
          <ul>
            <li><Icon name="check" size={20} />Dienstplan und Kalender</li>
            <li><Icon name="check" size={20} />Team, Stunden und Kosten</li>
            <li><Icon name="check" size={20} />Urlaubsantrag genehmigen</li>
          </ul>
          <form action={demoLoginAction}>
            <input type="hidden" name="rolle" value="leitung" />
            <button className="primary">Leitung ansehen</button>
          </form>
        </section>
        <section className="card">
          <h2>Als Mitarbeiterin</h2>
          <p className="muted">Lea Hoffmann arbeitet im Kindergarten. Am besten am Handy.</p>
          <ul>
            <li><Icon name="check" size={20} />Ein- und Ausstempeln</li>
            <li><Icon name="check" size={20} />Eigene Schichten und Stunden</li>
            <li><Icon name="check" size={20} />Urlaub beantragen</li>
          </ul>
          <form action={demoLoginAction}>
            <input type="hidden" name="rolle" value="team" />
            <button className="primary">Mitarbeiterin ansehen</button>
          </form>
        </section>
      </div>
      <p className="notice"><Icon name="info" size={20} /><span>Alle Besucher teilen sich diese Demo. Bitte keine echten Daten eintragen. Jede Nacht um 3:30 Uhr wird alles zurückgesetzt.</span></p>
      <p><a className="btn" href={`${urls().app}/register`}>Eigene Firma anlegen</a></p>
    </div>
  );
}
