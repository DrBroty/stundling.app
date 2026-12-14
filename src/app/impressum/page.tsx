import { OPERATOR } from "@/lib/operator";

export const metadata = { title: "Impressum" };

export default function Impressum() {
  return (
    <div className="card">
      <h1>Impressum</h1>
      <h2>Angaben gemäß § 5 DDG</h2>
      <p>{OPERATOR.name}<br />{OPERATOR.street}<br />{OPERATOR.city}<br />{OPERATOR.country}</p>
      <h2>Kontakt</h2>
      <p>E-Mail: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a></p>
      <h2>Verantwortlich für den Inhalt (§ 18 Abs. 2 MStV)</h2>
      <p>{OPERATOR.name}, Anschrift wie oben</p>
      <p className="muted">Hinweis: Umsatzsteuer-ID und Gewerbeangaben ergänzen, sobald vorhanden.</p>
    </div>
  );
}
