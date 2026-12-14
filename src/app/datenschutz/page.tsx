export const metadata = { title: "Datenschutz" };

export default function Datenschutz() {
  return (
    <div className="card">
      <h1>Datenschutzerklärung</h1>
      <p className="error"><strong>Entwurf / Platzhalter:</strong> Vor dem öffentlichen Start juristisch prüfen lassen.</p>
      <h2>Verantwortlicher</h2>
      <p>[Name und Anschrift wie im Impressum]</p>
      <h2>Verarbeitete Daten</h2>
      <p>Name, E-Mail-Adresse, Passwort (nur als Hash), Passkey-Öffentlicher-Schlüssel, Firmenzugehörigkeit und Rolle. Später: Arbeitszeiten, Dienstpläne, Abwesenheiten.</p>
      <h2>Zweck und Rechtsgrundlage</h2>
      <p>Bereitstellung des Dienstes (Art. 6 Abs. 1 lit. b DSGVO).</p>
      <h2>Hosting</h2>
      <p>Server in der EU (geplant: Hetzner, Deutschland). Auftragsverarbeitungsvertrag (AVV) wird bereitgestellt.</p>
      <h2>Cookies</h2>
      <p>Nur technisch notwendige Cookies (Anmeldung). Kein Tracking.</p>
      <h2>Ihre Rechte</h2>
      <p>Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch, Beschwerde bei einer Aufsichtsbehörde.</p>
    </div>
  );
}
