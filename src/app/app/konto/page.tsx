import { Icon } from "@/components/Icon";
import { cookies } from "next/headers";
import { requireUser, SESSION_COOKIE } from "@/lib/session";
import { asUser, getPool } from "@/lib/db";
import { listPasskeys } from "@/lib/webauthn";
import Link from "next/link";
import { getMemberships } from "@/lib/service";
import { ROLE_LABEL } from "@/lib/roles";
import { getEmployment } from "@/lib/employment";
import { fmtMinutes, localDay } from "@/lib/time";
import { getProfile, listSessions } from "@/lib/account";
import { PasskeyAdd } from "@/components/Passkey";
import { ActionForm } from "@/components/ActionForm";
import { PushToggle } from "@/components/PushToggle";
import { pushEnabled, vapidPublicKey } from "@/lib/push";
import { savePrefsAction } from "../../push-actions";
import { AddCompany } from "@/components/AddCompany";
import {
  changePasswordAction, deleteAccountAction, deletePasskeyAction, requestEmailChangeAction,
  revokeOtherSessionsAction, revokeSessionAction, setThemeAction,
} from "../../actions";
import { updateProfileAction } from "../../profile-actions";
import { resetPinAction } from "../../terminal-actions";

const TABS = [["profil", "Profil"], ["firmen", "Firmen"], ["sicherheit", "Sicherheit"], ["mitteilungen", "Mitteilungen"], ["darstellung", "Darstellung"], ["daten", "Daten"]] as const;

export const metadata = { title: "Konto" };
export const dynamic = "force-dynamic";

export default async function Konto({ searchParams }: { searchParams: Promise<{ email?: string; ansicht?: string }> }) {
  const user = await requireUser();
  const { email, ansicht } = await searchParams;
  const view = TABS.some(([k]) => k === ansicht) ? ansicht! : email ? "sicherheit" : "profil";
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value ?? null;
  const t = jar.get("theme")?.value;
  const theme = t === "light" || t === "dark" ? t : "auto";
  const year = Number(localDay(new Date()).slice(0, 4));
  const { passkeys, sessions, memberships, profile, contracts, prefs } = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    return {
      prefs: (await c.query("select plan, absence, reminder, staffing from push_prefs where user_id = $1", [user.id])).rows[0] ?? { plan: true, absence: true, reminder: true, staffing: true },
      passkeys: await listPasskeys(c, user.id),
      sessions: await listSessions(c, user.id, token),
      memberships: ms,
      profile: await getProfile(c, user.id),
      contracts: new Map(await Promise.all(ms.map(async (m) => [m.companyId, await getEmployment(c, m.companyId, user.id, year)] as const))),
    };
  });
  const when = (d: Date) => new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" }).format(d);
  return (
    <>
      <Link className="back-link" href="/app/einstellungen"><Icon name="chevron" />Einstellungen</Link>
      <h1>Konto</h1>
      <nav className="subtabs" aria-label="Konto Bereiche">
        {TABS.map(([k, label]) => <Link key={k} href={k === "profil" ? "/app/konto" : `/app/konto?ansicht=${k}`} aria-current={view === k}>{label}</Link>)}
      </nav>
      {email === "ok" && <p className="ok">Die neue E-Mail-Adresse ist aktiv.</p>}
      {email === "fehler" && <p className="error" role="alert">Der Link ist ungültig oder abgelaufen. Bitte die Änderung neu anfordern.</p>}
      {view === "profil" && (
        <div className="grid">
          <section className="card">
          <h2>Persönliche Daten</h2>
          <p className="muted">{user.email}</p>
          <ActionForm action={updateProfileAction} submit="" auto>
            <label htmlFor="name">Name</label>
            <input id="name" name="name" defaultValue={profile.name} autoComplete="name" maxLength={100} required />
            <label htmlFor="street">Straße und Nummer</label>
            <input id="street" name="street" defaultValue={profile.street} autoComplete="street-address" maxLength={120} />
            <div className="row" style={{ gap: ".75rem", alignItems: "flex-start" }}>
              <div style={{ flex: "0 0 7rem" }}><label htmlFor="zip">PLZ</label><input id="zip" name="zip" defaultValue={profile.zip} autoComplete="postal-code" inputMode="numeric" maxLength={10} /></div>
              <div style={{ flex: 1 }}><label htmlFor="city">Ort</label><input id="city" name="city" defaultValue={profile.city} autoComplete="address-level2" maxLength={80} /></div>
            </div>
            <label htmlFor="phone">Telefon</label>
            <input id="phone" name="phone" type="tel" defaultValue={profile.phone} autoComplete="tel" maxLength={40} />
            <label htmlFor="birthday">Geburtsdatum</label>
            <input id="birthday" name="birthday" type="date" defaultValue={profile.birthday} autoComplete="bday" />
          </ActionForm>
          <p className="muted hint">Alles außer dem Namen ist freiwillig. Leitung und Inhaber Ihrer Firmen sehen diese Daten (z. B. für Lohn und Verträge), Kollegen nicht.</p>
        </section>
        </div>
      )}
      {view === "firmen" && (
        <div className="grid">
          <section className="card">
          <h2>Meine Firmen</h2>
          <ul className="list">
            {memberships.map((m) => (
              <li key={m.companyId} className="row between">
                <span>{m.companyName} <span className="badge">{ROLE_LABEL[m.role]}</span>
                  {contracts.get(m.companyId) && <span className="muted hint" style={{ display: "block", margin: 0 }}>{fmtMinutes(contracts.get(m.companyId)!.weeklyMinutes)} pro Woche · {contracts.get(m.companyId)!.vacationDays} Urlaubstage</span>}
                </span>
                <Link className="btn small" href={`/app/firma?firma=${m.companyId}`}>Verwalten</Link>
              </li>
            ))}
            <li className="add-row"><AddCompany /></li>
          </ul>
        </section>
        </div>
      )}
      {view === "sicherheit" && (
        <div className="grid">
          <section className="card">
          <h2>E-Mail-Adresse ändern</h2>
          <p className="muted">Wir schicken einen Bestätigungs-Link an die neue Adresse. Erst danach gilt sie.</p>
          <ActionForm action={requestEmailChangeAction} submit="Link senden">
            <label htmlFor="newemail">Neue E-Mail-Adresse</label>
            <input id="newemail" name="email" type="email" autoComplete="email" required />
            <label htmlFor="emailpw">Passwort zur Bestätigung</label>
            <input id="emailpw" name="password" type="password" autoComplete="current-password" required />
          </ActionForm>
        </section>
          <section className="card">
          <h2>Passwort ändern</h2>
          <ActionForm action={changePasswordAction} submit="Passwort ändern">
            <label htmlFor="current">Aktuelles Passwort</label>
            <input id="current" name="current" type="password" autoComplete="current-password" required />
            <label htmlFor="pw">Neues Passwort (mind. 10 Zeichen)</label>
            <input id="pw" name="password" type="password" autoComplete="new-password" minLength={10} required />
            <label htmlFor="pw2">Wiederholen</label>
            <input id="pw2" name="password2" type="password" autoComplete="new-password" minLength={10} required />
          </ActionForm>
          <p className="muted hint">Alle anderen Geräte werden danach abgemeldet.</p>
        </section>
          <section className="card">
          <h2>Anmeldung per Passkey</h2>
          <p className="muted">Mit Fingerabdruck, Gesicht oder Gerätecode anmelden, ohne Passwort.</p>
          <ul className="list">
            {passkeys.map((p) => (
              <li key={p.id} className="row between">
                <span>{p.label} <span className="muted">· {p.createdAt.toLocaleDateString("de-DE")}</span></span>
                <form action={deletePasskeyAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="small danger">Löschen</button>
                </form>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: ".75rem" }}><PasskeyAdd /></div>
        </section>
          <section className="card">
          <h2>Angemeldete Geräte</h2>
          <ul className="list">
            {sessions.map((s) => (
              <li key={s.id} className="row between">
                <span>{s.device || "Unbekanntes Gerät"}{s.current && <span className="badge" style={{ marginLeft: ".5rem" }}>dieses Gerät</span>}<br /><span className="muted">seit {when(s.createdAt)}</span></span>
                {!s.current && (
                  <form action={revokeSessionAction}>
                    <input type="hidden" name="id" value={s.id} />
                    <button className="small">Abmelden</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {sessions.length > 1 && <form action={revokeOtherSessionsAction} style={{ marginTop: ".75rem" }}><button>Alle anderen abmelden</button></form>}
        </section>
        </div>
      )}
      {view === "sicherheit" && memberships.length > 0 && (
        <section className="card">
          <h2>Stempel-PIN</h2>
          <p className="muted hint">Wenn Ihr Betrieb am Tablet das Stempeln mit PIN erlaubt, können Sie sich hier eine sechsstellige PIN erzeugen. Sie erscheint nur einmal. Eine neue PIN macht die alte ungültig.</p>
          {memberships.map((m) => (
            <ActionForm key={m.companyId} action={resetPinAction} submit={`PIN für ${m.companyName} erzeugen`} quiet>
              <input type="hidden" name="companyId" value={m.companyId} />
            </ActionForm>
          ))}
        </section>
      )}
      {view === "mitteilungen" && (
        <section className="card narrowcol">
          <h2>Mitteilungen</h2>
          {pushEnabled() ? (
            <>
              <PushToggle publicKey={vapidPublicKey()} />
              <h3 style={{ marginTop: "1.25rem" }}>Worüber</h3>
              <ActionForm action={savePrefsAction} submit="" auto>
                <div className="check-list">
                  <label><input type="checkbox" name="plan" defaultChecked={prefs.plan} />Dienstplan veröffentlicht</label>
                  <label><input type="checkbox" name="absence" defaultChecked={prefs.absence} />Urlaub genehmigt oder abgelehnt</label>
                  <label><input type="checkbox" name="reminder" defaultChecked={prefs.reminder} />Erinnerung, wenn die Schicht begonnen hat und nicht gestempelt wurde</label>
                  <label><input type="checkbox" name="staffing" defaultChecked={prefs.staffing} />Unterbesetzung im Plan (nur Leitung)</label>
                </div>
              </ActionForm>
            </>
          ) : (
            <p className="muted">Benachrichtigungen sind noch nicht eingerichtet.</p>
          )}
        </section>
      )}

      {view === "darstellung" && (
        <div className="grid">
          <section className="card">
            <h2>Darstellung</h2>
            <p className="muted">Gilt für dieses Gerät. „Automatisch“ folgt der Einstellung deines Geräts.</p>
            <form action={setThemeAction} className="theme-choice">
              {([["auto", "Automatisch"], ["light", "Hell"], ["dark", "Dunkel"]] as const).map(([k, label]) => (
                <button key={k} name="theme" value={k} aria-pressed={theme === k} className={theme === k ? "primary" : ""}>{label}</button>
              ))}
            </form>
          </section>
        </div>
      )}
      {view === "daten" && (
        <div className="grid">
          <section className="card">
          <h2>Meine Daten</h2>
          <p className="muted">Alle Daten, die zu Ihrem Konto gespeichert sind (Profil, Zeiten, Schichten), als Datei.</p>
          <a className="btn" href="/api/konto/export" download>Daten herunterladen</a>
        </section>
          <section className="card">
          <h2>Konto löschen</h2>
          <p className="muted">Name, E-Mail, Passwort, Passkeys und Geräte werden entfernt. Arbeitszeitnachweise bleiben bei der Firma, wie gesetzlich vorgeschrieben, ohne Ihren Namen. Sind Sie das einzige Mitglied einer Firma, wird auch diese Firma gelöscht.</p>
          <ActionForm action={deleteAccountAction} submit="" hold="Konto löschen (halten)">
            <label htmlFor="delpw">Passwort</label>
            <input id="delpw" name="password" type="password" autoComplete="current-password" required />
            <label htmlFor="delconfirm">Zur Sicherheit „löschen“ eintippen</label>
            <input id="delconfirm" name="confirm" autoComplete="off" required />
          </ActionForm>
        </section>
        </div>
      )}
    </>
  );
}
