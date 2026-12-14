export const metadata = { title: "Impressum" };

export default function Impressum() {
  return (
    <div className="card">
      <h1>Impressum</h1>
      <p className="error"><strong>Platzhalter:</strong> Vor dem öffentlichen Start mit den echten Angaben füllen (§ 5 DDG).</p>
      <p>[Vor- und Nachname / Firma]<br />[Straße Hausnummer]<br />[PLZ Ort]</p>
      <p>Kontakt: [E-Mail], [Telefon]</p>
      <p>Umsatzsteuer-ID (falls vorhanden): [USt-IdNr.]</p>
    </div>
  );
}
