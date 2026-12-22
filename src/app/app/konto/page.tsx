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
import { RowDialog } from "@/components/RowDialog";
import { SettingsHead } from "@/components/SettingsHead";
import { AddCompany } from "@/components/AddCompany";
import {
  changePasswordAction, deleteAccountAction, deletePasskeyAction, requestEmailChangeAction,
  revokeOtherSessionsAction, revokeSessionAction, logoutAction,
} from "../../actions";
import { updateProfileAction } from "../../profile-actions";
import { resetPinAction } from "../../terminal-actions";


export const metadata = { title: "Konto" };
export const dynamic = "force-dynamic";

export default async function Konto({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const user = await requireUser();
  const { email } = await searchParams;
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value ?? null;
  const year = Number(localDay(new Date()).slice(0, 4));
  const { passkeys, sessions, memberships, profile, contracts } = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    return {
      passkeys: await listPasskeys(c, user.id),
      sessions: await listSessions(c, user.id, token),
      memberships: ms,
      profile: await getProfile(c, user.id),
      contracts: new Map(await Promise.all(ms.map(async (m) => [m.companyId, await getEmployment(c, m.companyId, user.id, year)] as const))),
    };
  });
  const when = (d: Date) => new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" }).format(d);
  const initials = profile.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="settings">
      <SettingsHead title="Konto" />
      <div className="profile-head">
        <i className="avatar" aria-hidden="true">{initials}</i>
        <div><strong>{profile.name}</strong><span className="muted">{user.email}</span>{memberships[0] && <> <span className="badge">{ROLE_LABEL[memberships[0].role]}</span></>}</div>
      </div>
      {email === "ok" && <p className="ok">Die neue E-Mail-Adresse ist aktiv.</p>}
      {email === "fehler" && <p className="error" role="alert">Der Link ist ungültig oder abgelaufen. Bitte die Änderung neu anfordern.</p>}

      <div className="konto-cols">
      <div>
      <h2 className="settings-group">Profildaten</h2>
      <section className="card">
        <ActionForm action={updateProfileAction} submit="" auto>
          <label htmlFor="name">Name</label>
          <input id="name" name="name" defaultValue={profile.name} autoComplete="name" maxLength={100} required />
          <label htmlFor="phone">Telefon</label>
          <input id="phone" name="phone" type="tel" defaultValue={profile.phone} autoComplete="tel" maxLength={40} placeholder="+49…" />
          <label htmlFor="street">Straße und Nummer</label>
          <input id="street" name="street" defaultValue={profile.street} autoComplete="street-address" maxLength={120} />
          <div className="row" style={{ gap: ".75rem", alignItems: "flex-start" }}>
            <div style={{ flex: "0 0 7rem" }}><label htmlFor="zip">PLZ</label><input id="zip" name="zip" defaultValue={profile.zip} autoComplete="postal-code" inputMode="numeric" maxLength={10} /></div>
            <div style={{ flex: 1 }}><label htmlFor="city">Ort</label><input id="city" name="city" defaultValue={profile.city} autoComplete="address-level2" maxLength={80} /></div>
          </div>
          <label htmlFor="birthday">Geburtsdatum</label>
          <input id="birthday" name="birthday" type="date" defaultValue={profile.birthday} autoComplete="bday" />
        </ActionForm>
        <p className="muted hint">Alles außer dem Namen ist freiwillig. Leitung und Inhaber deiner Firmen sehen diese Daten (z. B. für Lohn und Verträge), Kollegen nicht. Änderungen werden automatisch gespeichert.</p>
      </section>
      </div>
      <div>
      <h2 className="settings-group">Sicherheit</h2>
      <ul className="settings-list">
        <RowDialog label="E-Mail ändern" sub={user.email}>
          <p className="muted">Wir schicken einen Bestätigungs-Link an die neue Adresse. Erst danach gilt sie.</p>
          <ActionForm action={requestEmailChangeAction} submit="Link senden">
            <label htmlFor="newemail">Neue E-Mail-Adresse</label>
            <input id="newemail" name="email" type="email" autoComplete="email" required />
            <label htmlFor="emailpw">Passwort zur Bestätigung</label>
            <input id="emailpw" name="password" type="password" autoComplete="current-password" required />
          </ActionForm>
        </RowDialog>
        <RowDialog label="Passwort ändern" sub="Danach werden alle anderen Geräte abgemeldet">
          <ActionForm action={changePasswordAction} submit="Passwort ändern">
            <label htmlFor="current">Aktuelles Passwort</label>
            <input id="current" name="current" type="password" autoComplete="current-password" required />
            <label htmlFor="pw">Neues Passwort (mind. 10 Zeichen)</label>
            <input id="pw" name="password" type="password" autoComplete="new-password" minLength={10} required />
            <label htmlFor="pw2">Wiederholen</label>
            <input id="pw2" name="password2" type="password" autoComplete="new-password" minLength={10} required />
          </ActionForm>
        </RowDialog>
        <RowDialog label="Passkeys" sub={passkeys.length ? `${passkeys.length} eingerichtet` : "Anmelden ohne Passwort"}>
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
        </RowDialog>
        <RowDialog label="Angemeldete Geräte" sub={`${sessions.length} ${sessions.length === 1 ? "Gerät" : "Geräte"}`}>
          <ul className="list">
            {sessions.map((s) => (
              <li key={s.id} className="row between">
                <span>{s.device || "Unbekanntes Gerät"}{s.current && <span className="badge" style={{ marginLeft: ".5rem" }}>dieses Gerät</span>}<br /><span className="muted">seit {when(s.createdAt)}</span></span>
                {!s.current && (
                  <ActionForm action={revokeSessionAction} submit="">
                    <input type="hidden" name="id" value={s.id} />
                    <button className="small">Abmelden</button>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </RowDialog>
        {sessions.length > 1 && (
          <li><ActionForm action={revokeOtherSessionsAction} submit=""><button className="row-btn" aria-label="Alle anderen Sitzungen beenden"><span className="settings-text"><strong>Alle anderen Sitzungen beenden</strong></span></button></ActionForm></li>
        )}
        {memberships.length > 0 && (
          <RowDialog label="Stempel-PIN" sub="Für das Stempeln am Tablet">
            <p className="muted hint">Wenn dein Betrieb am Tablet das Stempeln mit PIN erlaubt, kannst du dir hier eine sechsstellige PIN erzeugen. Sie erscheint nur einmal. Eine neue PIN macht die alte ungültig.</p>
            {memberships.map((m) => (
              <ActionForm key={m.companyId} action={resetPinAction} submit={`PIN für ${m.companyName} erzeugen`} quiet>
                <input type="hidden" name="companyId" value={m.companyId} />
              </ActionForm>
            ))}
          </RowDialog>
        )}
      </ul>

      <h2 className="settings-group">Meine Firmen</h2>
      <ul className="settings-list">
        {memberships.map((m) => (
          <li key={m.companyId}>
            <Link href={`/app/firma?firma=${m.companyId}`}>
              <span className="settings-text"><strong>{m.companyName}</strong><small>{ROLE_LABEL[m.role]}{contracts.get(m.companyId) ? ` · ${fmtMinutes(contracts.get(m.companyId)!.weeklyMinutes)} pro Woche · ${contracts.get(m.companyId)!.vacationDays} Urlaubstage` : ""}</small></span>
              <span className="settings-go">›</span>
            </Link>
          </li>
        ))}
        <li className="add-row"><AddCompany /></li>
      </ul>

      <h2 className="settings-group">Deine Daten</h2>
      <ul className="settings-list">
        <li><a href="/api/konto/export" download aria-label="Alle Daten herunterladen"><span className="settings-text"><strong>Alle Daten herunterladen</strong><small>Profil, Zeiten, Schichten als Datei</small></span></a></li>
      </ul>

      <h2 className="settings-group">Gefahrenzone</h2>
      <ul className="settings-list">
        <RowDialog label="Account löschen" sub="Name, E-Mail, Passkeys und Geräte werden entfernt" danger>
          <p className="muted">Arbeitszeitnachweise bleiben bei der Firma, wie gesetzlich vorgeschrieben, ohne deinen Namen. Bist du das einzige Mitglied einer Firma, wird auch diese Firma gelöscht.</p>
          <ActionForm action={deleteAccountAction} submit="" hold="Konto löschen (halten)">
            <label htmlFor="delpw">Passwort</label>
            <input id="delpw" name="password" type="password" autoComplete="current-password" required />
            <label htmlFor="delconfirm">Zur Sicherheit „löschen“ eintippen</label>
            <input id="delconfirm" name="confirm" autoComplete="off" required />
          </ActionForm>
        </RowDialog>
      </ul>
      </div>
      </div>
      <form action={logoutAction}><button className="logout-btn">Abmelden</button></form>
    </div>
  );
}
