import Link from "next/link";
import Image from "next/image";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Demo für Kita und Hort", description: "Stundling ausprobieren: Beispiel für Kita und Hort mit erfundenen Daten." };

const WOCHE = [
  { d: "Mo", n: 14, t: ["Kinderkonferenz"], today: true },
  { d: "Di", n: 15, t: ["Elternabend"] },
  { d: "Mi", n: 16, t: ["Teamsitzung"] },
  { d: "Do", n: 17, t: ["Ausflug Hort"] },
  { d: "Fr", n: 18, t: ["Nikolausfeier"] },
  { d: "Sa", n: 19, t: [] },
  { d: "So", n: 20, t: [] },
];
const GRUPPEN = [
  { n: "Krippe", sub: "Mäuse", da: 9, soll: 10 },
  { n: "Kindergarten", sub: "Käfer", da: 21, soll: 24 },
  { n: "Hort", sub: "ab 13:00 Uhr", da: 0, soll: 18 },
];
const DIENST = [
  { zeit: "06:30 – 14:30", name: "Frühdienst", wer: "Sven, Lea, Mira" },
  { zeit: "09:00 – 17:00", name: "Mitteldienst", wer: "Anja, Tom" },
  { zeit: "11:30 – 18:00", name: "Spätdienst, Hort", wer: "Jana, Ole" },
];

export default function Demo() {
  return (
    <>
      <section className="demo-head">
        <span className="pill">Demo · Kita und Hort</span>
        <h1>Probier es aus, ohne Anmeldung.</h1>
        <p className="lead muted">Kita Sonnenkäfer mit erfundenen Daten. Links die Leitung am Computer, rechts eine Erzieherin am Handy. Dienstplan und Urlaub sind Vorschau, die Zeiterfassung gibt es schon.</p>
      </section>

      <div className="demo">
        <figure className="demo-desk" aria-label="Vorschau der Leitungs-Ansicht am Computer">
          <div className="d-rail" aria-hidden="true">
            <Image src="/icon.svg" alt="" width={34} height={34} unoptimized />
            <span className="on"><Icon name="grid" />Übersicht</span>
            <span><Icon name="calendar" />Kalender</span>
            <span><Icon name="plan" />Dienstplan</span>
            <span><Icon name="team" />Team</span>
            <span><Icon name="palm" />Urlaub</span>
          </div>
          <div className="d-main">
            <p className="muted" style={{ margin: 0 }}>Montag, 14. Dezember 2026</p>
            <h2>Guten Morgen, Anja</h2>
            <div className="weekstrip" style={{ marginTop: ".75rem" }}>
              {WOCHE.map((w) => (
                <div key={w.d} className={`wd${w.today ? " today" : ""}${w.d === "Sa" || w.d === "So" ? " we" : ""}`}>
                  <span>{w.d}</span><strong>{w.n}</strong><em>{w.t[0] ?? "–"}</em>
                </div>
              ))}
            </div>
            <div className="d-grid">
              <div className="card">
                <h3>Heute im Haus</h3>
                <ul className="list">
                  {GRUPPEN.map((g) => (
                    <li key={g.n} className="row between">
                      <span><strong>{g.n}</strong> <span className="muted">· {g.sub}</span></span>
                      <span className="badge">{g.da} von {g.soll} Kindern</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="card">
                <h3>Dienste heute <span className="badge">Vorschau</span></h3>
                <ul className="list">
                  {DIENST.map((d) => (
                    <li key={d.name}><strong>{d.name}</strong> <span className="muted">· {d.zeit}</span><br /><span className="muted">{d.wer}</span></li>
                  ))}
                </ul>
              </div>
              <div className="card">
                <h3>Anträge <span className="badge">Vorschau</span></h3>
                <ul className="list">
                  <li className="row between"><span>Urlaub Lea · 22.12. bis 02.01.</span><span className="badge">offen</span></li>
                  <li className="row between"><span>Tausch Tom und Jana · Fr</span><span className="badge">offen</span></li>
                  <li className="row between"><span>Fortbildung Mira · 21.01.</span><span className="badge">offen</span></li>
                </ul>
              </div>
              <div className="card">
                <h3>Zeiten dieser Woche</h3>
                <div className="bars">
                  {[["Sven", 82], ["Lea", 74], ["Mira", 66], ["Anja", 90]].map(([n, w]) => (
                    <div key={n as string} className="bar-row"><span>{n}</span><div className="bar"><i style={{ width: `${w}%` }} /></div><span className="num">{Math.round(Number(w) * 0.4)} h</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </figure>

        <figure className="demo-phone" aria-label="Vorschau der Mitarbeiter-App am Handy">
          <div className="phone big">
            <div className="p-screen">
              <h2>Hey Lena!</h2>
              <div className="p-card"><span className="muted small">NÄCHSTER EINSATZ</span><br />Heute 07:00 – 15:00 · Mäuse</div>
              <div className="p-card center">
                <span className="muted">Eingestempelt seit 06:58</span>
                <span className="mock-clock">02:14:36</span>
                <div className="mock-btns"><span className="mock-btn">Pause</span><span className="mock-btn solid">Ausstempeln</span></div>
              </div>
              <div className="p-card">
                <span className="muted small">DIESE WOCHE</span>
                <div className="p-days">
                  {["Mo", "Di", "Mi", "Do", "Fr"].map((d, i) => <span key={d} className={i === 0 ? "on" : ""}>{d}<br /><b>{[14, 15, 16, 17, 18][i]}</b></span>)}
                </div>
              </div>
              <div className="p-stats"><div className="p-card center"><b>2,2 h</b><br /><span className="muted small">Heute</span></div><div className="p-card center"><b>31,5 h</b><br /><span className="muted small">Woche</span></div></div>
            </div>
            <div className="p-tabs" aria-hidden="true"><span className="on">Stempeln</span><span>Monat</span><span>Plan</span><span>Profil</span></div>
          </div>
        </figure>
      </div>

      <section className="cta-band">
        <h2>Gefällt dir das?</h2>
        <p>Firma anlegen und selbst loslegen. Kita, Hort, Pflege, Handwerk und mehr.</p>
        <Link className="btn big" href="/register">Kostenlos starten</Link>
      </section>
    </>
  );
}
