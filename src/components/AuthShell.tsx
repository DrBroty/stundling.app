import { BrandMark } from "./Brand";
import { Icon } from "./Icon";

/** Zweispaltige Anmeldeseite: links das Formular, rechts (ab Tablet quer) die Marke mit drei Zeitstreifen wie im Logo. */
export function AuthShell({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-main" aria-labelledby="auth-h">
        <h1 id="auth-h">{title}</h1>
        {lead && <p className="lead">{lead}</p>}
        {children}
      </section>
      <aside className="auth-side" aria-hidden="true">
        <BrandMark size={44} />
        <div>
          <h2>Zeit erfassen, ohne Zettel.</h2>
          <p>Ein Tipp zum Stempeln, auch ohne Netz. Am Monatsende liegen alle Stunden bereit.</p>
        </div>
        <div className="auth-strips">
          <span style={{ width: "78%" }}><b>06:28</b>Eingestempelt</span>
          <span style={{ width: "92%", marginLeft: "8%" }}><b>11:45</b>Pause</span>
          <span style={{ width: "58%" }}><b>14:35</b>Feierabend<Icon name="check" size={16} /></span>
        </div>
        <ul className="auth-side-facts">
          <li><Icon name="shield" size={18} />Server in Deutschland</li>
          <li><Icon name="lock" size={18} />Anmeldung auch mit Passkey</li>
        </ul>
      </aside>
    </div>
  );
}
