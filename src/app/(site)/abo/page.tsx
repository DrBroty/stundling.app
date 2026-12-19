import Link from "next/link";
import { Icon } from "@/components/Icon";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getMemberships } from "@/lib/service";
import { accessOf, getBilling, syncSeatsIfNeeded } from "@/lib/billing";
import { billingEnabled } from "@/lib/stripe";
import { euro, PER_SEAT_CENTS, priceCents, TIERS, TRIAL_DAYS, yearlyCents } from "@/lib/pricing";
import { fmtDay, localDay } from "@/lib/time";
import { checkoutAction, portalAction } from "@/app/abo-actions";
import { logoutAction } from "@/app/actions";

export const metadata = { title: "Abo", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Abo({ searchParams }: { searchParams: Promise<{ firma?: string; ok?: string; fehler?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === sp.firma) ?? ms[0];
    if (!current) return null;
    const b = await getBilling(c, current.companyId);
    if (b && current.role === "owner") await syncSeatsIfNeeded(c, current.companyId, b);
    return { current, b };
  });
  if (!data) return <div className="narrowcol"><div className="card"><p>Sie gehören noch zu keiner Firma. <Link href="/app">Zur Übersicht</Link></p></div></div>;
  const { current, b } = data;
  const owner = current.role === "owner";
  const enabled = billingEnabled();
  const access = accessOf(b, new Date());
  const seats = b?.seats ?? 1;

  return (
    <div className="narrowcol stack">
      <div><Link className="back-link" href="/app"><Icon name="chevron" />Zurück zur App</Link>
      <h1>Abo</h1></div>
      {sp.fehler && <p className="error" role="alert">{sp.fehler}</p>}
      {sp.ok && <p className="ok">Danke! Das Abo wird gleich freigeschaltet, das dauert nur einen Moment.</p>}

      <section className="card">
        <h2>{current.companyName}</h2>
        {!enabled && <p>Bezahlung ist noch nicht eingerichtet. Bis dahin ist alles kostenlos nutzbar.</p>}
        {enabled && b && (
          <ul className="list">
            <li><span className="muted">Stand</span><br />
              {b.status === "active" && <>Abo aktiv{b.periodEnd && <>, nächste Zahlung am {fmtDay(localDay(b.periodEnd))}</>}</>}
              {b.status === "trial" && access.state === "trial" && <>Testphase, noch {access.daysLeft} {access.daysLeft === 1 ? "Tag" : "Tage"} (bis {fmtDay(localDay(b.trialEndsAt))})</>}
              {b.status === "trial" && access.state !== "trial" && <>Testphase abgelaufen</>}
              {b.status === "past_due" && <>Zahlung offen. Bitte Zahlungsart prüfen.</>}
              {b.status === "canceled" && <>Gekündigt{b.periodEnd && <>, lief bis {fmtDay(localDay(b.periodEnd))}</>}</>}
            </li>
            <li><span className="muted">Plätze (Mitglieder der Firma)</span><br />{seats}</li>
            <li><span className="muted">Preis pro Monat, netto</span><br />{euro(priceCents(seats))}</li>
          </ul>
        )}
        {enabled && owner && b && (
          <div className="row">
            {b.status !== "active" && (
              <form action={checkoutAction}>
                <input type="hidden" name="companyId" value={current.companyId} />
                <button className="primary" name="interval" value="month">Monatlich zahlen</button>
                <button name="interval" value="year">Jährlich zahlen ({euro(yearlyCents(seats))}, 2 Monate gratis)</button>
              </form>
            )}
            {b.hasCustomer && (
              <form action={portalAction}>
                <input type="hidden" name="companyId" value={current.companyId} />
                <button>Zahlungsart, Rechnungen, Kündigung</button>
              </form>
            )}
          </div>
        )}
        {enabled && !owner && <p className="muted">Das Abo verwaltet der Inhaber der Firma.</p>}
      </section>

      <section className="card">
        <h2>Preise</h2>
        <p className="muted">Pro Monat, netto zuzüglich Umsatzsteuer. Ein Platz ist ein Mitglied der Firma. {TRIAL_DAYS} Tage kostenlos testen. Bei jährlicher Zahlung sind 2 Monate gratis. Gutscheincodes geben Sie beim Bezahlen ein.</p>
        <ul className="list">
          <li>1 bis 49 Plätze: {euro(PER_SEAT_CENTS)} pro Platz</li>
          {TIERS.map((t) => <li key={t.from}>{t.to === null ? `Ab ${t.from} Plätzen` : `${t.from} bis ${t.to} Plätze`}: {euro(t.fixedCents)} fest</li>)}
        </ul>
      </section>
      <form action={logoutAction}><button className="small ghost">Abmelden</button></form>
    </div>
  );
}
