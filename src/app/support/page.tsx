import { OPERATOR, SUPPORT_URL } from "@/lib/operator";

export const metadata = {
  title: "Support",
  description: "Hilfe zu Stundling: Anleitungen lesen, ein Problem melden und den Stand deiner Anfragen ansehen.",
};

export default function Support() {
  return (
    <div className="card" style={{ maxWidth: "52rem", marginInline: "auto" }}>
      <h1>Support</h1>
      <p className="muted">Wir antworten meist am selben Tag. Für eine Anfrage brauchen Sie kein Konto.</p>
      <dl className="feature-list" style={{ marginTop: "1.25rem" }}>
        <div>
          <dt>Hilfe lesen</dt>
          <dd>Anleitungen zu Anmeldung, Einladung und Passwort.</dd>
          <dd><a className="btn" href={SUPPORT_URL}>Zur Hilfe</a></dd>
        </div>
        <div>
          <dt>Problem melden</dt>
          <dd>Beschreiben Sie, was nicht klappt. Die Antwort kommt per Mail.</dd>
          <dd><a className="btn primary" href={`${SUPPORT_URL}/melden`}>Problem melden</a></dd>
        </div>
        <div>
          <dt>Meine Anfragen</dt>
          <dd>Mit der Mail-Adresse Ihrer Anfrage anmelden, ganz ohne Passwort. Dort sehen Sie alle Anfragen und Antworten.</dd>
          <dd><a className="btn" href={`${SUPPORT_URL}/anmelden`}>Anmelden</a></dd>
        </div>
        <div>
          <dt>Per Mail</dt>
          <dd>
            <a href="mailto:support@stundling.app">support@stundling.app</a>. Aus der Mail wird eine Anfrage, Antworten landen im selben Verlauf.
            Allgemeine Fragen: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>.
          </dd>
        </div>
        <div>
          <dt>Läuft alles?</dt>
          <dd>Den aktuellen Stand der Dienste sehen Sie auf der <a href="https://status.stundling.app">Statusseite</a>.</dd>
        </div>
      </dl>
    </div>
  );
}
