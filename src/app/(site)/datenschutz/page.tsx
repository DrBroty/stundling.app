import { HOSTER, OPERATOR } from "@/lib/operator";

export const metadata = { title: "Datenschutz", description: "Datenschutzerklärung von Stundling: welche Daten verarbeitet werden, Hosting in Deutschland, keine Tracking-Cookies.", alternates: { canonical: "/datenschutz" } };

export default function Datenschutz() {
  return (
    <article className="prose">
      <h1>Datenschutzerklärung</h1>
      <p className="muted">Stand: 22.12.2026</p>
      <h2>Verantwortlicher</h2>
      <p>{OPERATOR.name}, {OPERATOR.street}, {OPERATOR.city}, {OPERATOR.country}<br />E-Mail: {OPERATOR.email}</p>
      <h2>Ihr Konto</h2>
      <p>Für Ihr Konto speichern wir Name, E-Mail-Adresse, Passwort (nur als Hash), öffentliche Passkey-Schlüssel sowie Ihre angemeldeten Geräte (z. B. „Firefox auf Windows“) mit Zeitpunkt. Adresse, Telefon und Geburtsdatum sind freiwillig und werden verschlüsselt gespeichert. Rechtsgrundlage: Vertrag (Art. 6 Abs. 1 lit. b DSGVO).</p>
      <h2>Daten aus dem Betrieb</h2>
      <p>Nutzt Ihr Betrieb Stundling, verarbeiten wir in seinem Auftrag (Art. 28 DSGVO): Firmenzugehörigkeit und Rolle, Arbeitszeiten und Pausen mit Änderungsprotokoll, Monatsfreigaben und Unterschriften, Stundenkonto, Dienstpläne und Schichttausch, Urlaub und andere Abwesenheiten sowie Angaben zur Beschäftigung wie Wochenstunden, Stundenlohn und Eintritt. Verantwortlich ist dann Ihr Betrieb. Bitte wenden Sie sich mit Fragen zuerst an ihn.</p>
      <h2>Krankmeldungen</h2>
      <p>Bei einer Krankmeldung speichern wir den Zeitraum, ob ein Attest vorliegt und eine freiwillige Notiz. Bitte tragen Sie keine Diagnose ein. Notiz und Attest-Hinweis sind verschlüsselt. Die Krankmeldung sehen nur Sie und die Leitung Ihres Betriebs, Kollegen sehen „abwesend“. Rechtsgrundlage für den Betrieb: Art. 9 Abs. 2 lit. b DSGVO, § 26 Abs. 3 BDSG.</p>
      <h2>Standort beim Stempeln</h2>
      <p>Der Betrieb kann für ein Terminal eine Standortprüfung einschalten. Dann fragt Ihr Browser beim Stempeln nach Ihrer Position. Der Server prüft damit nur, ob Sie in der Nähe des Terminals sind. Ihre Koordinaten werden nicht gespeichert, nur das Ergebnis, wenn Sie außerhalb waren oder die Prüfung nicht möglich war.</p>
      <h2>Stempeln ohne Internet und Benachrichtigungen</h2>
      <p>Damit Sie ohne Internet stempeln können, liegen Ihre Stempelzeiten bis zur Übertragung auf Ihrem Gerät. Schalten Sie Benachrichtigungen ein, speichern wir die Zustelladresse Ihres Browsers. Die Nachrichten laufen verschlüsselt über den Dienst des Browser-Herstellers (z. B. Apple, Google, Mozilla). Rechtsgrundlage: Ihre Einwilligung (Art. 6 Abs. 1 lit. a DSGVO). Sie können sie in den Einstellungen jederzeit abschalten.</p>
      <h2>Bezahlung</h2>
      <p>Das Abo rechnen wir über Stripe ab (Stripe Payments Europe, Limited, Irland). Stripe erhält Firmenname, E-Mail-Adresse des Inhabers, den Betrag und die Zahlungsdaten, die Sie dort eingeben. Kartendaten sehen und speichern wir nicht. Stripe kann Daten auch in den USA verarbeiten. Daten Ihrer Mitarbeiter gehen nicht an Stripe. Rechtsgrundlage: Vertrag (Art. 6 Abs. 1 lit. b DSGVO).</p>
      <h2>Speicherdauer</h2>
      <p>Anmeldungen laufen nach 30 Tagen ab. Löschen Sie Ihr Konto, entfernen wir Name, E-Mail-Adresse, Passwort, Passkeys und Geräte. Arbeitszeitnachweise bleiben ohne Ihren Namen beim Betrieb, weil er sie mindestens zwei Jahre aufbewahren muss (§ 16 Abs. 2 ArbZG). Löscht der Inhaber die Firma, werden alle Daten der Firma gelöscht. In Datensicherungen verschwinden gelöschte Daten, sobald neuere Sicherungen sie ersetzen.</p>
      <h2>Hosting</h2>
      <p>Server in Deutschland bei {HOSTER.name}, {HOSTER.address}. Mit dem Hoster besteht ein Auftragsverarbeitungsvertrag. Für Firmenkunden stellen wir einen AVV bereit.</p>
      <h2>E-Mail-Versand</h2>
      <p>Systemmails (z. B. Einladung, Passwort zurücksetzen) werden über Cloudflare Email versendet.</p>
      <h2>Support</h2>
      <p>Wenn Sie uns über das Support-System (support.stundling.app oder per Mail an support@stundling.app) schreiben, speichern wir Name, E-Mail-Adresse, Betreff, Nachrichten und Anhänge, um Ihre Anfrage zu beantworten (Art. 6 Abs. 1 lit. b und f DSGVO). Die Daten liegen verschlüsselt in einer eigenen Datenbank, getrennt von den Daten der Stundling-App. Ein Konto ist nicht nötig. Die Anmeldung zu „Meine Anfragen“ geht per Link an Ihre Mail-Adresse.</p>
      <h2>IP-Adresse</h2>
      <p>Ihre IP-Adresse ist nötig, um Ihnen die Seiten zu schicken. Zum Schutz vor Angriffen (z. B. Ausprobieren von Passwörtern) merkt sie sich der Server vorübergehend im Arbeitsspeicher. Rechtsgrundlage: berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO).</p>
      <h2>Cookies</h2>
      <p>Nur technisch notwendige Cookies (Anmeldung). Kein Tracking.</p>
      <h2>Ihre Rechte</h2>
      <p>Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch, Widerruf einer Einwilligung, Beschwerde bei einer Aufsichtsbehörde. Ihre eigenen Daten können Sie in der App unter Konto selbst herunterladen.</p>
    </article>
  );
}
