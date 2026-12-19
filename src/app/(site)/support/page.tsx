import { OPERATOR, SUPPORT_URL } from "@/lib/operator";
import { Icon } from "@/components/Icon";

export const metadata = {
  title: "Support",
  description: "Hilfe zu Stundling: Anleitungen lesen, ein Problem melden und den Stand Ihrer Anfragen ansehen. Antwort meist am selben Tag.",
  alternates: { canonical: "/support" },
};

export default function Support() {
  return (
    <div className="prose-wide">
      <h1>Support</h1>
      <p className="lead">Wir antworten meist am selben Tag. Für eine Anfrage brauchen Sie kein Konto.</p>
      <div className="support-grid">
        <section className="support-main">
          <span className="settings-ico"><Icon name="mail" /></span>
          <h2>Problem melden</h2>
          <p className="muted">Beschreiben Sie, was nicht klappt. Die Antwort kommt per E-Mail, alle Nachrichten bleiben in einem Verlauf.</p>
          <a className="btn primary" href={`${SUPPORT_URL}/melden`}>Problem melden</a>
        </section>
        <ul className="settings-list support-list">
          <li><a href={SUPPORT_URL}><span className="settings-ico"><Icon name="file" /></span><span className="settings-text"><strong>Hilfe lesen</strong><small>Anleitungen zu Anmeldung, Einladung und Passwort</small></span><span className="settings-go"><Icon name="external" /></span></a></li>
          <li><a href={`${SUPPORT_URL}/anmelden`}><span className="settings-ico"><Icon name="user" /></span><span className="settings-text"><strong>Meine Anfragen</strong><small>Mit der E-Mail-Adresse Ihrer Anfrage anmelden, ganz ohne Passwort</small></span><span className="settings-go"><Icon name="external" /></span></a></li>
          <li><a href="https://status.stundling.app"><span className="settings-ico"><Icon name="cloud" /></span><span className="settings-text"><strong>Statusseite</strong><small>Läuft alles? Der aktuelle Stand aller Dienste</small></span><span className="settings-go"><Icon name="external" /></span></a></li>
        </ul>
      </div>
      <section className="support-mail" aria-labelledby="mail-h">
        <h2 id="mail-h">Per E-Mail</h2>
        <p><a href="mailto:support@stundling.app">support@stundling.app</a>. Aus der Mail wird eine Anfrage, Antworten landen im selben Verlauf.</p>
        <p>Allgemeine Fragen: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a></p>
      </section>
    </div>
  );
}
