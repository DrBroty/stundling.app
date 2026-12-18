import Link from "next/link";
import { cookies } from "next/headers";
import { currentUser } from "@/lib/session";
import { isDemoMode, urls } from "@/lib/hosts";
import { Brand } from "@/components/Brand";
import { ThemeButton } from "@/components/ThemeButton";
import { SiteMenu } from "@/components/SiteMenu";
import { logoutAction } from "@/app/actions";
import "./demo/demo.css";

/** Website-Hülle: Kopfzeile, Inhalt, Fußzeile. Gilt für Startseite, Anmeldung, Support und Rechtliches. */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const u = urls();
  const t = (await cookies()).get("theme")?.value;
  const theme = t === "light" || t === "dark" ? t : "auto";
  const home = `${u.web}/`;
  return (
    <div className="site">
      <header className="site-head">
        <div className="site-head-in">
          <Brand href={user ? "/app" : home} label={user ? "Stundling, zur App" : undefined} />
          {isDemoMode() && <span className="demo-tag" title="Erfundene Daten, jede Nacht zurückgesetzt">Demo</span>}
          <nav className="site-nav" aria-label="Hauptmenü">
            <a href={`${home}#funktionen`}>Funktionen</a>
            <a href={`${home}#preise`}>Preise</a>
            <a href={u.demo}>Demo</a>
            <Link href="/support">Support</Link>
          </nav>
          <div className="site-actions">
            <ThemeButton theme={theme} className="hide-s" />
            {user ? (
              <>
                <Link className="btn small primary" href="/app">Zur App</Link>
                <form action={logoutAction} className="hide-s"><button className="small ghost">Abmelden</button></form>
              </>
            ) : (
              <>
                <Link className="btn small ghost hide-xs" href="/login">Anmelden</Link>
                <Link className="btn small primary" href="/register"><span className="hide-s">Kostenlos testen</span><span className="show-s">Testen</span></Link>
              </>
            )}
            <SiteMenu>
              <a href={`${home}#funktionen`}>Funktionen</a>
              <a href={`${home}#preise`}>Preise</a>
              <a href={u.demo}>Demo ansehen</a>
              <Link href="/support">Support</Link>
              {!user && <Link href="/login">Anmelden</Link>}
              {user && <form action={logoutAction}><button className="ghost">Abmelden</button></form>}
            </SiteMenu>
          </div>
        </div>
      </header>
      <main id="inhalt" className="site-main">{children}</main>
      <footer className="site-foot">
        <div className="site-foot-in">
          <div className="foot-brand">
            <Brand href={home} small />
            <p>Arbeitszeiterfassung für kleine und mittlere Betriebe. Server in Deutschland, Quellcode offen.</p>
          </div>
          <nav aria-labelledby="f-produkt">
            <h2 id="f-produkt">Produkt</h2>
            <a href={`${home}#funktionen`}>Funktionen</a>
            <a href={`${home}#preise`}>Preise</a>
            <a href={u.demo}>Demo</a>
            {user ? <Link href="/app">Zur App</Link> : <><Link href="/register">Firma anlegen</Link><Link href="/login">Anmelden</Link></>}
          </nav>
          <nav aria-labelledby="f-hilfe">
            <h2 id="f-hilfe">Hilfe</h2>
            <Link href="/support">Support</Link>
            <a href="https://status.stundling.app">Statusseite</a>
            <a href="mailto:kontakt@stundling.app">kontakt@stundling.app</a>
          </nav>
          <nav aria-labelledby="f-recht">
            <h2 id="f-recht">Rechtliches</h2>
            <Link href="/impressum">Impressum</Link>
            <Link href="/datenschutz">Datenschutz</Link>
            <a href="https://github.com/DrBroty/stundling.app">Quellcode (AGPL-3.0)</a>
          </nav>
        </div>
        <div className="site-foot-base">
          <p>© {new Date().getFullYear()} Stundling</p>
          <ThemeButton theme={theme} withLabel />
        </div>
      </footer>
    </div>
  );
}
