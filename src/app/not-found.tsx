import Link from "next/link";
import { Brand } from "@/components/Brand";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Seite nicht gefunden", robots: { index: false } };

/** 404 für alle Bereiche: eigene schlanke Hülle, weil Website- und App-Layout hier nicht greifen. */
export default function NotFound() {
  return (
    <div className="site">
      <header className="site-head"><div className="site-head-in"><Brand href="/" /></div></header>
      <main id="inhalt" className="site-main">
        <div className="status-box">
          <span className="status-ico"><Icon name="search" /></span>
          <h1>Seite nicht gefunden</h1>
          <p className="muted">Diese Adresse gibt es nicht (mehr). Vielleicht hilft einer dieser Wege weiter.</p>
          <div className="row">
            <Link className="btn primary" href="/app">Zur App</Link>
            <Link className="btn" href="/">Zur Startseite</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
