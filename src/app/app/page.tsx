import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canChangeRole, canInvite, canRemove, canSeeMembers, ROLE_LABEL, type Role } from "@/lib/roles";
import { getMemberships, listInvitations, listMembers } from "@/lib/service";
import { listPasskeys } from "@/lib/webauthn";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyAdd } from "@/components/Passkey";
import {
  changeRoleAction, deletePasskeyAction, inviteAction, logoutAction, removeMemberAction, revokeInviteAction,
} from "../actions";

export const metadata = { title: "Übersicht" };
export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ firma?: string }> }) {
  const user = await requireUser();
  const { firma } = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const memberships = await getMemberships(c, user.id);
    const current = memberships.find((m) => m.companyId === firma) ?? memberships[0];
    const members = current && canSeeMembers(current.role) ? await listMembers(c, current.companyId) : [];
    const invites = current && canSeeMembers(current.role) ? await listInvitations(c, current.companyId) : [];
    const passkeys = await listPasskeys(c, user.id);
    return { memberships, current, members, invites, passkeys };
  });
  const { memberships, current, members, invites, passkeys } = data;

  return (
    <>
      <div className="row between" style={{ marginBottom: "1rem" }}>
        <h1 style={{ margin: 0 }}>{current ? current.companyName : "Übersicht"}</h1>
        <form action={logoutAction}><button className="small">Abmelden</button></form>
      </div>
      <p className="muted">Angemeldet als {user.name} ({user.email}){current && <> · Rolle: <span className="badge">{ROLE_LABEL[current.role]}</span></>}</p>

      {memberships.length > 1 && (
        <nav className="row" aria-label="Firma wählen" style={{ marginBottom: "1rem" }}>
          {memberships.map((m) => (
            <Link key={m.companyId} className="btn small" href={`/app?firma=${m.companyId}`} aria-current={m.companyId === current?.companyId}>
              {m.companyName}
            </Link>
          ))}
        </nav>
      )}

      {!current && <div className="card"><p>Sie gehören noch zu keiner Firma. Bitte Einladung annehmen.</p></div>}

      {current && (
        <section className="card">
          <h2>Zeiterfassung</h2>
          <p className="muted">Stempeln, Zeiten nachtragen, Monatsübersicht und Überstundenkonto.</p>
          <div className="row">
            <Link className="btn primary" href={`/app/zeit?firma=${current.companyId}`}>Stempeluhr öffnen</Link>
            <Link className="btn" href={`/app/zeit/monat?firma=${current.companyId}`}>Monatsübersicht</Link>
          </div>
        </section>
      )}

      <div className="grid">
        {current && canSeeMembers(current.role) && (
          <section className="card">
            <h2>Team</h2>
            <ul className="list">
              {members.map((m) => (
                <li key={m.userId} className="row between">
                  <span>{m.name}<br /><span className="muted">{m.email}</span></span>
                  <span className="row">
                    {canChangeRole(current.role) ? (
                      <form action={changeRoleAction} className="row">
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <select name="role" defaultValue={m.role} aria-label={`Rolle von ${m.name}`}>
                          {(["owner", "manager", "employee"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        <button className="small">Ändern</button>
                      </form>
                    ) : <span className="badge">{ROLE_LABEL[m.role]}</span>}
                    {m.userId !== user.id && canRemove(current.role, m.role) && (
                      <form action={removeMemberAction}>
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <button className="small danger">Entfernen</button>
                      </form>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {current && canInvite(current.role, "employee") && (
          <section className="card">
            <h2>Person einladen</h2>
            <ActionForm action={inviteAction} submit="Einladung erstellen">
              <input type="hidden" name="companyId" value={current.companyId} />
              <label htmlFor="inv-email">E-Mail</label>
              <input id="inv-email" name="email" type="email" required />
              <label htmlFor="inv-role">Rolle</label>
              <select id="inv-role" name="role" defaultValue="employee">
                <option value="employee">{ROLE_LABEL.employee}</option>
                {canInvite(current.role, "manager") && <option value="manager">{ROLE_LABEL.manager}</option>}
              </select>
            </ActionForm>
            <p className="muted">E-Mail-Versand folgt. Bis dahin den Link selbst weitergeben (7 Tage gültig).</p>
            {invites.length > 0 && (
              <>
                <h2 style={{ marginTop: "1rem" }}>Offene Einladungen</h2>
                <ul className="list">
                  {invites.map((i) => (
                    <li key={i.id} className="row between">
                      <span>{i.email} <span className="badge">{ROLE_LABEL[i.role]}</span></span>
                      <form action={revokeInviteAction}>
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="id" value={i.id} />
                        <button className="small danger">Zurückziehen</button>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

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
      </div>
    </>
  );
}
