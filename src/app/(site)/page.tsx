import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { urls } from "@/lib/hosts";
import { euro, PER_SEAT_CENTS, TIERS, TRIAL_DAYS } from "@/lib/pricing";
import { HOSTER } from "@/lib/operator";
import { Icon, type IconName } from "@/components/Icon";

export const metadata: Metadata = {
  title: { absolute: "Stundling: Arbeitszeiterfassung für kleine und mittlere Betriebe" },
  description: `Digitale Arbeitszeiterfassung per Handy, Tablet oder PC, auch ohne Netz. Pausen, Monatsübersicht, Überstundenkonto, Freigabe und Export für die Lohnabrechnung. Server in Deutschland. ${TRIAL_DAYS} Tage kostenlos testen.`,
  alternates: { canonical: "/" },
  // openGraph ersetzt den Wert aus dem Layout komplett (flache Zusammenführung), daher alles vollständig
  openGraph: { type: "website", locale: "de_DE", siteName: "Stundling", title: "Stundling: Arbeitszeit erfassen, ohne Zettel", description: "Ein Tipp zum Stempeln, auch ohne Netz. Am Monatsende liegen Soll, Ist und Überstunden fertig vor.", url: "/", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Stundling: Arbeitszeit erfassen, ohne Zettel" }] },
};

/* Produktvorschau: Live-Ansicht „Heute“ mit erfundenen Daten aus der Demo (Kita Sonnenkäfer). Achse 6 bis 18 Uhr. */
const FROM = 6, TO = 18, NOW = 10 + 40 / 60;
const x = (h: number) => `${((h - FROM) / (TO - FROM)) * 100}%`;
const w = (a: number, b: number) => `${((b - a) / (TO - FROM)) * 100}%`;
const t = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
type Row = { name: string; initials: string; plan: [number, number]; live?: number; brk?: [number, number]; sum: string };
const ROWS: Row[] = [
  { name: "Lea Hoffmann", initials: "LH", plan: [6.5, 14.5], live: 6 + 28 / 60, sum: "4:12 h" },
  { name: "Sven Albrecht", initials: "SA", plan: [6.5, 14.5], live: 6 + 34 / 60, brk: [9.5, 9.75], sum: "3:51 h" },
  { name: "Mira Yildiz", initials: "MY", plan: [6.5, 14.5], live: 6 + 31 / 60, sum: "4:09 h" },
  { name: "Anja Berger", initials: "AB", plan: [9, 17], live: 8 + 57 / 60, sum: "1:43 h" },
  { name: "Tom Krüger", initials: "TK", plan: [9, 17], live: 9 + 4 / 60, sum: "1:36 h" },
  { name: "Jana Lorenz", initials: "JL", plan: [11.5, 18], sum: "–" },
  { name: "Ole Petersen", initials: "OP", plan: [11.5, 18], sum: "–" },
];

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "clock", title: "Stempeluhr", text: "Ein Tipp zum Ein- und Ausstempeln, mit Pause. Ohne Netz läuft die Uhr weiter, die Zeiten werden gesendet, sobald wieder Verbindung besteht." },
  { icon: "calendar", title: "Monatsübersicht", text: "Soll, Ist, Differenz und Überstundenkonto für jede Person, ohne Rechnen. Nachträge und Korrekturen nur mit Begründung, jede Änderung steht im Protokoll." },
  { icon: "check", title: "Freigabe und Export", text: "Die Leitung gibt den Monat frei, beide Seiten unterschreiben digital. Dazu PDF-Monatsnachweis und CSV für die Lohnabrechnung." },
  { icon: "plan", title: "Dienstplan", text: "Wochenplan mit Schichtvorlagen und Bereichen. Veröffentlichen, Schichten tauschen, die Leitung genehmigt." },
  { icon: "palm", title: "Urlaub und Abwesenheit", text: "Anträge mit Genehmigung, Resturlaub, Krankmeldungen und ein Teamkalender, in dem alle sehen, wer da ist." },
  { icon: "monitor", title: "Tablet als Stempeluhr", text: "Ein Tablet im Betrieb zeigt einen QR-Code. Mitarbeitende scannen ihn mit dem Handy, wahlweise mit PIN oder Standortprüfung." },
  { icon: "alert", title: "Arbeitszeitgesetz im Blick", text: "Hinweise zu Tageshöchstzeit, Pausen und Ruhezeit direkt in der Monatsübersicht. Ein Hilfsmittel, keine Rechtsberatung." },
];

export default async function Home() {
  if (await currentUser()) redirect("/app");
  const demo = urls().demo;
  const ld = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Stundling",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android, iOS, Windows, macOS",
    inLanguage: "de",
    description: "Digitale Arbeitszeiterfassung für kleine und mittlere Betriebe: Stempeluhr, Monatsübersicht, Überstundenkonto, Dienstplan und Urlaub.",
    offers: { "@type": "Offer", price: (PER_SEAT_CENTS / 100).toFixed(2), priceCurrency: "EUR", description: `Pro Platz und Monat, netto. ${TRIAL_DAYS} Tage kostenlos testen.` },
    license: "https://www.gnu.org/licenses/agpl-3.0.html",
  };
  return (
    <div className="landing">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <section className="hero" aria-labelledby="hero-h">
        <div className="wrap">
          <div className="hero-copy">
            <h1 id="hero-h">Arbeitszeit erfassen, ohne Zettel.</h1>
            <p className="lead">Stundling ist die Stempeluhr für kleine und mittlere Betriebe, etwa in Kita, Pflege und Handwerk. Ihr Team stempelt am Handy, Tablet oder PC, auch ohne Netz. Am Monatsende stehen Soll, Ist und Überstunden fertig für die Lohnabrechnung.</p>
            <div className="hero-cta">
              <Link className="btn primary big" href="/register">{TRIAL_DAYS} Tage kostenlos testen</Link>
              <a className="btn big" href={demo}>Demo ansehen</a>
            </div>
            <ul className="hero-facts">
              <li><Icon name="check" />Keine Installation nötig</li>
              <li><Icon name="cloudOff" />Stempeln auch ohne Netz</li>
              <li><Icon name="shield" />Server in Deutschland</li>
            </ul>
          </div>

          <figure className="preview" aria-labelledby="preview-cap">
            <div className="board">
              <div className="board-bar">
                <strong>Heute</strong><span>Kita Sonnenkäfer</span>
                <span className="seg" aria-hidden="true"><span aria-current="true">Tag</span><span>Woche</span></span>
              </div>
              <div className="board-grid">
                <div className="board-axis" aria-hidden="true">
                  <span />
                  <span className="ticks">{[6, 8, 10, 12, 14, 16, 18].map((h) => <span key={h} style={{ left: x(h) }}>{h}</span>)}<b className="now-tick" style={{ left: x(NOW) }}>jetzt</b></span>
                  <span />
                </div>
                {ROWS.map((r) => (
                  <div className="board-row" key={r.name}>
                    <span className="who"><span className="avatar avatar-s" aria-hidden="true">{r.initials}</span><span>{r.name.split(" ")[0]}<span className="ln"> {r.name.split(" ")[1]}</span></span></span>
                    <span className="track">
                      <span className="strip plan" style={{ left: x(r.plan[0]), width: w(r.plan[0], r.plan[1]) }}><span className="strip-t">{t(r.plan[0])}–{t(r.plan[1])}</span></span>
                      {r.live !== undefined && <span className="strip live" style={{ left: x(r.live), width: w(r.live, NOW) }}><span className="strip-t">seit {t(r.live)}</span></span>}
                      {r.brk && <span className="strip brk" style={{ left: x(r.brk[0]), width: w(r.brk[0], r.brk[1]) }} />}
                      <i className="now" style={{ left: x(NOW) }} />
                    </span>
                    <span className="sum">{r.sum}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="phone-mock" aria-hidden="true">
              <div className="phone-notch" />
              <div className="phone-screen">
                <div className="clock-card is-running">
                  <div className="clock-top"><span className="clock-state is-running"><i className="status-dot" />Eingestempelt</span></div>
                  <div>
                    <span className="clock-time">04:12:36</span>
                    <p className="clock-sub">Seit 06:28 Uhr</p>
                  </div>
                  <div className="stempel-buttons two-up">
                    <button type="button" tabIndex={-1}><Icon name="pause" />Pause</button>
                    <button type="button" tabIndex={-1} className="danger"><Icon name="stop" />Aus</button>
                  </div>
                  <div className="day-strip"><i className="ds-work" style={{ flexGrow: 1 }} /><i className="ds-now" /></div>
                </div>
              </div>
            </div>
            <figcaption id="preview-cap" className="sr-only">Beispiel aus der App mit erfundenen Daten: Die Leitung sieht, wer heute eingestempelt ist und wer noch kommt. Daneben die Stempeluhr am Handy.</figcaption>
          </figure>
        </div>
      </section>
      <p className="wrap preview-note">Beispiel mit erfundenen Daten aus der Demo. Gelb: eingestempelt, hell: geplante Schicht.</p>

      <section className="band" aria-labelledby="tag-h">
        <div className="wrap">
          <h2 id="tag-h">So einfach ist ein Arbeitstag</h2>
          <p className="band-lead">Drei Handgriffe, ohne Schulung. Den Rest rechnet Stundling.</p>
          <ol className="dayline">
            <li>
              <span className="t">06:28</span>
              <div><h3>Einstempeln</h3><p>Ein Tipp am Handy, am Tablet im Eingang oder am PC. Die Zeit läuft, auch wenn das Netz weg ist.</p><p className="mini"><span className="mini-btn"><Icon name="play" size={16} />Einstempeln</span></p></div>
            </li>
            <li>
              <span className="t">11:45</span>
              <div><h3>Pause</h3><p>Pause starten und beenden. Sie wird automatisch von der Arbeitszeit abgezogen.</p><p className="mini"><span className="mini-btn alt"><Icon name="pause" size={16} />Pause</span></p></div>
            </li>
            <li>
              <span className="t">14:35</span>
              <div><h3>Feierabend</h3><p>Ausstempeln. Tag, Woche und Überstundenkonto sind sofort aktuell.</p><p className="mini"><span className="mini-btn stop"><Icon name="stop" size={16} />Ausstempeln</span></p></div>
            </li>
          </ol>
        </div>
      </section>

      <section className="band band-alt" id="funktionen" aria-labelledby="f-h">
        <div className="wrap">
          <h2 id="f-h">Was Stundling Ihnen abnimmt</h2>
          <p className="band-lead">Kein Einsammeln von Stundenzetteln, kein Abtippen, kein Nachrechnen von Überstunden. Alles, was der Arbeitstag braucht, in einer App.</p>
          <dl className="features-list">
            {FEATURES.map((f) => (
              <div key={f.title}><dt><Icon name={f.icon} />{f.title}</dt><dd>{f.text}</dd></div>
            ))}
          </dl>
        </div>
      </section>

      <section className="band" aria-labelledby="rollen-h">
        <div className="wrap">
          <h2 id="rollen-h">Gemacht für alle im Betrieb</h2>
          <p className="band-lead">Jede Rolle sieht, was sie braucht. Mehr nicht.</p>
          <div className="roles">
            <div className="role">
              <h3>Für Mitarbeitende</h3>
              <ul>
                <li><Icon name="check" size={20} />Stempeln mit einem Tipp, große Knöpfe, klare Anzeige</li>
                <li><Icon name="check" size={20} />Eigene Stunden, Überstunden und Resturlaub jederzeit sehen</li>
                <li><Icon name="check" size={20} />Schichten ansehen, tauschen und Urlaub beantragen</li>
                <li><Icon name="check" size={20} />Als App auf dem Handy installierbar, ohne App-Store</li>
              </ul>
            </div>
            <div className="role">
              <h3>Für Leitung und Inhaber</h3>
              <ul>
                <li><Icon name="check" size={20} />Live sehen, wer heute da ist und wer noch fehlt</li>
                <li><Icon name="check" size={20} />Monate prüfen, freigeben und unterschreiben</li>
                <li><Icon name="check" size={20} />Personalkosten schätzen, Minijob-Grenze im Blick</li>
                <li><Icon name="check" size={20} />Team einladen, Rollen vergeben, mehrere Standorte</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="band band-alt" aria-labelledby="sicher-h">
        <div className="wrap">
          <h2 id="sicher-h">Ihre Daten bleiben Ihre Daten</h2>
          <p className="band-lead">Arbeitszeiten sind Personaldaten. Stundling behandelt sie so.</p>
          <dl className="trust">
            <div><dt><Icon name="shield" />Server in Deutschland</dt><dd>Gehostet bei {HOSTER.name.replace(" GmbH", "")}. Ein Vertrag zur Auftragsverarbeitung (AVV) steht für Firmenkunden bereit.</dd></div>
            <div><dt><Icon name="building" />Firmen strikt getrennt</dt><dd>Doppelt abgesichert: in der App und direkt in der Datenbank. Keine Firma sieht Daten einer anderen.</dd></div>
            <div><dt><Icon name="lock" />Verschlüsselt und ohne Passwortzwang</dt><dd>Sensible Angaben wie Adresse oder Krankmeldungen werden verschlüsselt gespeichert. Anmeldung auch per Passkey.</dd></div>
            <div><dt><Icon name="code" />Offen und ohne Tracking</dt><dd>Nur technisch notwendige Cookies, kein Tracking. Der Quellcode ist öffentlich (AGPL-3.0).</dd></div>
          </dl>
        </div>
      </section>

      <section className="band" id="preise" aria-labelledby="preise-h">
        <div className="wrap pricing">
          <div>
            <h2 id="preise-h">Ein Preis, der mit Ihrem Team wächst</h2>
            <p className="band-lead">Alle Funktionen in jedem Tarif. {TRIAL_DAYS} Tage kostenlos testen, ohne Zahlungsdaten. Bei jährlicher Zahlung sind 2 Monate gratis.</p>
            <dl className="price-tiers">
              <div><dt>1 bis 49 Personen</dt><dd>{euro(PER_SEAT_CENTS)} pro Person</dd></div>
              {TIERS.map((tier) => <div key={tier.from}><dt>{tier.to === null ? `Ab ${tier.from} Personen` : `${tier.from} bis ${tier.to} Personen`}</dt><dd>{euro(tier.fixedCents)} pauschal</dd></div>)}
            </dl>
            <p className="hint">Preise pro Monat, netto zuzüglich Umsatzsteuer. Gezählt werden alle Mitglieder der Firma.</p>
          </div>
          <div className="price-main">
            <div className="amount">{euro(PER_SEAT_CENTS)}</div>
            <p className="unit">pro Person und Monat, netto</p>
            <ul>
              <li><Icon name="check" size={20} />Stempeluhr, Monatsübersicht, Export</li>
              <li><Icon name="check" size={20} />Dienstplan, Urlaub und Kalender</li>
              <li><Icon name="check" size={20} />Tablet-Stempeluhr ohne Aufpreis</li>
              <li><Icon name="check" size={20} />Daten jederzeit exportierbar</li>
            </ul>
            <Link className="btn primary big" href="/register" style={{ width: "100%" }}>Firma anlegen und testen</Link>
          </div>
        </div>
      </section>

      <section className="closing" aria-labelledby="los-h">
        <div className="wrap">
          <h2 id="los-h">Bereit für den ersten Stempel?</h2>
          <p>Firma anlegen, Team per Link einladen, loslegen. In wenigen Minuten startklar.</p>
          <div className="hero-cta">
            <Link className="btn primary big" href="/register">{TRIAL_DAYS} Tage kostenlos testen</Link>
            <a className="btn big on-dark" href={demo}>Demo ansehen</a>
          </div>
        </div>
      </section>
    </div>
  );
}
