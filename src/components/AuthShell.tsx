import Image from "next/image";

/** Zweispaltige Anmeldeseite: links Marke (nur ab Tablet), rechts das Formular. */
export function AuthShell({ title, lead, children }: { title: string; lead?: string; children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side" aria-hidden="true">
        <Image src="/icon.svg" alt="" width={56} height={56} unoptimized />
        <h2>Zeit erfassen.<br />Ohne Aufwand.</h2>
        <ul>
          <li>Ein Tipp zum Einstempeln</li>
          <li>Funktioniert auch ohne Netz</li>
          <li>Anmeldung per Passkey</li>
          <li>Hosting in der EU</li>
        </ul>
      </aside>
      <section className="auth-main">
        <h1>{title}</h1>
        {lead && <p className="muted lead">{lead}</p>}
        {children}
      </section>
    </div>
  );
}
