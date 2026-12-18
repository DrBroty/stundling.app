import { HOSTER, OPERATOR } from "@/lib/operator";

export const metadata = { title: "Datenschutz", description: "Datenschutzerklärung von Stundling: welche Daten verarbeitet werden, Hosting in Deutschland, keine Tracking-Cookies.", alternates: { canonical: "/datenschutz" } };

export default function Datenschutz() {
  return (
    <article className="prose">
      <h1>Datenschutzerklärung</h1>
      <p className="notice draft-note"><strong>Entwurf / Platzhalter:</strong>&nbsp;Vor dem öffentlichen Start juristisch prüfen lassen.</p>
      <h2>Verantwortlicher</h2>
      <p>{OPERATOR.name}, {OPERATOR.street}, {OPERATOR.city}, {OPERATOR.country}<br />E-Mail: {OPERATOR.email}</p>
      <h2>Verarbeitete Daten</h2>
      <p>Name, E-Mail-Adresse, Passwort (nur als Hash), Passkey-Öffentlicher-Schlüssel, Firmenzugehörigkeit und Rolle. Später: Arbeitszeiten, Dienstpläne, Abwesenheiten.</p>
      <h2>Zweck und Rechtsgrundlage</h2>
      <p>Bereitstellung des Dienstes (Art. 6 Abs. 1 lit. b DSGVO).</p>
      <h2>Hosting</h2>
      <p>Server in Deutschland bei {HOSTER.name}, {HOSTER.address}. Mit dem Hoster besteht ein Auftragsverarbeitungsvertrag. Für Firmenkunden stellen wir einen AVV bereit.</p>
      <h2>E-Mail-Versand</h2>
      <p>Systemmails (Einladung, Passwort zurücksetzen) werden über Cloudflare Email versendet.</p>
      <h2>Support</h2>
      <p>Wenn Sie uns über das Support-System (support.stundling.app oder per Mail an support@stundling.app) schreiben, speichern wir Name, E-Mail-Adresse, Betreff, Nachrichten und Anhänge, um Ihre Anfrage zu beantworten (Art. 6 Abs. 1 lit. b und f DSGVO). Die Daten liegen verschlüsselt in einer eigenen Datenbank, getrennt von den Daten der Stundling-App. Ein Konto ist nicht nötig. Die Anmeldung zu „Meine Anfragen“ geht per Link an Ihre Mail-Adresse.</p>
      <h2>Cookies</h2>
      <p>Nur technisch notwendige Cookies (Anmeldung). Kein Tracking.</p>
      <h2>Ihre Rechte</h2>
      <p>Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch, Beschwerde bei einer Aufsichtsbehörde.</p>
    </article>
  );
}
