import Link from "next/link";
import type { Metadata } from "next";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers, ROLE_LABEL } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { accessOf, getBilling, syncSeatsIfNeeded } from "@/lib/billing";
import { getRunning } from "@/lib/worktime";
import { AppNav } from "@/components/AppNav";
import { InstallHint } from "@/components/InstallHint";
import { Icon } from "@/components/Icon";
import { logoutAction } from "../actions";

// Angemeldeter Bereich: nie in Suchmaschinen
export const metadata: Metadata = { robots: { index: false, follow: false } };

const initialsOf = (n: string) => n.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lead, owner, companyId, access, info, running } = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const m = ms[0];
    const b = m ? await getBilling(c, m.companyId) : null;
    if (b && m.role === "owner") await syncSeatsIfNeeded(c, m.companyId, b);
    return {
      lead: !!m && canSeeMembers(m.role), owner: m?.role === "owner", companyId: m?.companyId, access: accessOf(b, new Date()),
      running: !!(await getRunning(c, user.id)),
      info: { name: user.name, initials: initialsOf(user.name), company: m?.companyName, role: m ? ROLE_LABEL[m.role] : undefined, companies: ms.length },
    };
  });

  if (access.state === "locked") {
    return (
      <main id="inhalt" className="locked">
        <section className="sheet narrowcol">
          <span className="locked-ico"><Icon name="lock" /></span>
          <h1>Zugang pausiert</h1>
          {owner ? (
            <p>Die Testphase ist vorbei. Mit einem Abo geht es sofort weiter, alle Daten bleiben erhalten.</p>
          ) : (
            <p>Der Zugang dieser Firma ist pausiert. Bitte wenden Sie sich an den Inhaber der Firma.</p>
          )}
          <div className="row">
            {owner && <Link className="btn primary" href={`/abo?firma=${companyId}`}>Zum Abo</Link>}
            <Link className="btn" prefetch={false} href="/api/konto/export"><Icon name="download" size={20} />Meine Daten herunterladen</Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell with-rail">
      <AppNav lead={lead} firma={lead} running={running} info={info} logout={logoutAction} />
      <div className="app-main">
        <InstallHint />
        {(access.state === "grace" || (access.state === "trial" && access.daysLeft <= 7)) && owner && (
          <output className="notice">
            <Icon name="info" size={20} />
            <span>
              {access.state === "trial" && <>Testphase: noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"}. </>}
              {access.state === "grace" && access.reason === "trial" && <>Die Testphase ist abgelaufen, noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"} Zugang. </>}
              {access.state === "grace" && access.reason === "payment" && <>Die Zahlung ist offen, noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"} Zugang. </>}
              <Link href={`/abo?firma=${companyId}`}>Zum Abo</Link>
            </span>
          </output>
        )}
        <main id="inhalt" className="app-content">{children}</main>
        <footer className="app-legal"><Link href="/impressum">Impressum</Link><Link href="/datenschutz">Datenschutz</Link><Link href="/support">Hilfe</Link></footer>
      </div>
    </div>
  );
}
