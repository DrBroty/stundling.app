import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships } from "@/lib/service";
import { accessOf, getBilling, syncSeatsIfNeeded } from "@/lib/billing";
import { AppNav } from "@/components/AppNav";
import { InstallHint } from "@/components/InstallHint";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lead, owner, companyId, access } = await asUser(getPool(), user.id, async (c) => {
    const m = (await getMemberships(c, user.id))[0];
    const b = m ? await getBilling(c, m.companyId) : null;
    if (b && m.role === "owner") await syncSeatsIfNeeded(c, m.companyId, b);
    return { lead: !!m && canSeeMembers(m.role), owner: m?.role === "owner", companyId: m?.companyId, access: accessOf(b, new Date()) };
  });

  if (access.state === "locked") {
    return (
      <main className="narrowcol stack">
        <h1>Zugang pausiert</h1>
        <section className="card">
          {owner ? (
            <p>Die Testphase ist vorbei. Mit einem Abo geht es sofort weiter, alle Daten bleiben erhalten.</p>
          ) : (
            <p>Der Zugang dieser Firma ist pausiert. Bitte wenden Sie sich an den Inhaber der Firma.</p>
          )}
          <div className="row">
            {owner && <Link className="btn primary" href={`/abo?firma=${companyId}`}>Zum Abo</Link>}
            <Link className="btn" prefetch={false} href="/api/konto/export">Meine Daten herunterladen</Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className="with-rail">
      <AppNav lead={lead} firma={lead} />
      <InstallHint />
      {(access.state === "grace" || (access.state === "trial" && access.daysLeft <= 7)) && owner && (
        <p className="muted hint" style={{ margin: 0 }}>
          {access.state === "trial" && <>Testphase: noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"}. </>}
          {access.state === "grace" && access.reason === "trial" && <>Die Testphase ist abgelaufen, noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"} Zugang. </>}
          {access.state === "grace" && access.reason === "payment" && <>Die Zahlung ist offen, noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"} Zugang. </>}
          <Link href={`/abo?firma=${companyId}`}>Zum Abo</Link>
        </p>
      )}
      {children}
      <p className="app-legal"><Link href="/impressum">Impressum</Link><Link href="/datenschutz">Datenschutz</Link></p>
    </div>
  );
}
