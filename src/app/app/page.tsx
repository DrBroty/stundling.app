import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canChangeRole, canInvite, canRemove, canSeeMembers, ROLE_LABEL, type Role } from "@/lib/roles";
import { getMemberships, listInvitations, listMembers } from "@/lib/service";
import { listPasskeys } from "@/lib/webauthn";
import { getRunning, listEntries } from "@/lib/worktime";
import { netSeconds } from "@/lib/calc";
import { addDays, fmtMinutes, localDay, WEEKDAY_SHORT, weekday, zonedToUtc } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyAdd } from "@/components/Passkey";
import {
  changeRoleAction, deletePasskeyAction, inviteAction, removeMemberAction, revokeInviteAction,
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
    const today = localDay(new Date());
    const monday = addDays(today, -((weekday(today) + 6) % 7));
    const week = current ? await listEntries(c, current.companyId, user.id, zonedToUtc(monday, "00:00")!, zonedToUtc(addDays(monday, 7), "00:00")!) : [];
    const running = await getRunning(c, user.id);
    return { memberships, current, members, invites, passkeys, week, monday, today, running };
  });
  const { memberships, current, members, invites, passkeys, week, monday, today, running } = data;
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(now));
  const greeting = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const min = week.filter((e) => localDay(e.startedAt) === day).reduce((a, e) => a + netSeconds(e, now), 0) / 60;
    return { day, min };
  });
  const weekMin = days.reduce((a, d) => a + d.min, 0);
  const todayMin = days.find((d) => d.day === today)?.min ?? 0;

  return (
    <>
      <p className="muted" style={{ margin: 0 }}>{new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "Europe/Berlin" }).format(now)}</p>
      <h1 style={{ marginBottom: ".25rem" }}>{greeting}, {user.name.split(" ")[0]}</h1>
      <p className="muted">{current ? current.companyName : "Übersicht"}{current && <> · <span className="badge">{ROLE_LABEL[current.role]}</span></>}</p>

      {current && (
        <>
          <div className="weekstrip" aria-label="Diese Woche">
            {days.map((d) => (
              <div key={d.day} className={`wd${d.day === today ? " today" : ""}${weekday(d.day) % 6 === 0 ? " we" : ""}`}>
                <span>{WEEKDAY_SHORT[weekday(d.day)]}</span>
                <strong>{Number(d.day.slice(8))}</strong>
                <em>{d.min > 0 ? fmtMinutes(d.min) : "–"}</em>
              </div>
            ))}
          </div>
          <div className="stats stats3">
            <div className="card"><span className="muted">Heute</span><strong>{fmtMinutes(todayMin)}</strong></div>
            <div className="card"><span className="muted">Diese Woche</span><strong>{fmtMinutes(weekMin)}</strong></div>
            <Link className="card stamp-card" href={`/app/zeit?firma=${current.companyId}`}>
              <span className="muted">{running ? "Eingestempelt" : "Bereit"}</span><strong>{running ? "Zur Stempeluhr" : "Einstempeln"} →</strong>
            </Link>
          </div>
        </>
      )}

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
