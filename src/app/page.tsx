import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/Icon";
import { currentUser } from "@/lib/session";

const DAYS = [
  { d: "Mo", h: 8.0, w: 80 }, { d: "Di", h: 7.5, w: 75 }, { d: "Mi", h: 8.5, w: 85 },
  { d: "Do", h: 6.0, w: 60 }, { d: "Fr", h: 4.0, w: 40 },
];

export default async function Home() {
  if (await currentUser()) redirect("/app");
  return (
    <>
      <section className="hero-full">
        <div className="hero-wrap">
          <div className="hero-text">
            <span className="pill">Für Kita, Hort, Pflege und Handwerk</span>
            <h1>Feierabend. Die Stunden sind <mark>schon da</mark>.</h1>
            <p className="lead">Stundling erfasst die Arbeitszeit deines Teams: stempeln, Pausen, Monatsübersicht und Überstunden. Ohne Zettel, auf Handy, Tablet und Computer.</p>
            <div className="row">
              <Link className="btn primary big" href="/register">Kostenlos starten</Link>
              <Link className="btn ghost-light big" href="/demo">Demo ansehen</Link>
            </div>
            <ul className="checks">
              <li>Keine Installation nötig</li>
              <li>Stempeln auch ohne Netz</li>
              <li>Anmeldung mit Passkey</li>
            </ul>
          </div>

          <div className="devices" aria-hidden="true">
            <div className="laptop">
              <strong>Diese Woche · 34 h</strong>
              {DAYS.map((x) => (
                <div key={x.d} className="bar-row"><span>{x.d}</span><div className="bar"><i style={{ width: `${x.w}%` }} /></div><span className="num">{x.h.toString().replace(".", ",")} h</span></div>
              ))}
            </div>
            <div className="phone">
              <div className="phone-screen">
                <span className="muted">Bäckerei Sonnenschein</span>
                <span className="mock-clock">06:42:18</span>
                <span className="muted">Pause 15 min</span>
                <div className="mock-btns"><span className="mock-btn">Pause</span><span className="mock-btn solid">Aus</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="steps" aria-labelledby="s-titel">
        <h2 id="s-titel">So läuft dein Tag mit Stundling</h2>
        <ol className="step-grid">
          <li><span className="num-badge">1</span><h3>Morgens einstempeln</h3><p className="muted">Ein Tipp in der App. Der Zähler läuft, auch wenn das Netz weg ist.</p></li>
          <li><span className="num-badge">2</span><h3>Pause machen</h3><p className="muted">Pause starten und beenden. Sie wird automatisch abgezogen.</p></li>
          <li><span className="num-badge">3</span><h3>Feierabend</h3><p className="muted">Ausstempeln. Am Monatsende liegen alle Stunden bereit, mit Überstundenkonto.</p></li>
        </ol>
      </section>

      <section className="features" id="funktionen" aria-labelledby="f-titel">
        <h2 id="f-titel">Alles, was der Arbeitstag braucht</h2>
        <div className="feature-grid">
          <article className="card feature"><span className="ico"><Icon name="clock" /></span><h3>Stempeluhr</h3><p className="muted">Ein Tipp zum Ein- und Ausstempeln, mit Pause. Läuft weiter, auch wenn das Netz weg ist.</p></article>
          <article className="card feature"><span className="ico"><Icon name="calendar" /></span><h3>Monatsübersicht</h3><p className="muted">Alle Tage auf einen Blick, mit Überstundenkonto. Zeiten einfach nachtragen.</p></article>
          <article className="card feature"><span className="ico"><Icon name="team" /></span><h3>Team und Rollen</h3><p className="muted">Personen einladen, Chefs sehen die Zeiten ihres Teams. Jede Firma ist strikt getrennt.</p></article>
          <article className="card feature soon"><span className="ico"><Icon name="plan" /></span><h3>Dienstplan <span className="badge">bald</span></h3><p className="muted">Schichten planen und tauschen.</p></article>
          <article className="card feature soon"><span className="ico"><Icon name="palm" /></span><h3>Urlaub <span className="badge">bald</span></h3><p className="muted">Anträge, Resturlaub und Krankmeldungen.</p></article>
          <article className="card feature"><span className="ico"><Icon name="lock" /></span><h3>Sicher und offen</h3><p className="muted">Hosting in der EU, Passkeys, Quellcode öffentlich (AGPL).</p></article>
        </div>
      </section>

      <section className="cta-band">
        <h2>Bereit für den ersten Stempel?</h2>
        <p>Firma anlegen, Team einladen, loslegen.</p>
        <Link className="btn big" href="/register">Firma anlegen</Link>
      </section>
    </>
  );
}
