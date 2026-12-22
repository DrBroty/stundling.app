import { Icon } from "@/components/Icon";
import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canChangeRole, canInvite, canRemove, ROLE_LABEL, type Role } from "@/lib/roles";
import { getMemberships, listInvitations, listMembers } from "@/lib/service";
import { getCompany, listHolidayOptions, listLocationInfos, STATES } from "@/lib/company";
import { EXTRA_DAYS } from "@/lib/holidays";
import { GeoPick } from "@/components/GeoPick";
import { listTerminals } from "@/lib/terminal";
import { createTerminalAction, deleteTerminalAction, newPairingAction, revokeTerminalAction, saveTerminalGeoAction, setTerminalPinAction } from "../../terminal-actions";
import { ActionForm } from "@/components/ActionForm";
import { changeRoleAction, inviteAction, removeMemberAction, revokeInviteAction } from "../../actions";
import {
  addLocationAction, createCompanyAction, deleteCompanyAction, leaveCompanyAction, transferOwnershipAction,
  setHolidayOptionsAction, updateCompanyAction, updateLocationAction,
} from "../../firma-actions";

export const metadata = { title: "Firma" };
const TITLES: Record<string, string> = { allgemein: "Betrieb", standorte: "Standorte", feiertage: "Feiertage", team: "Zugänge & Rollen", terminals: "Terminals", abo: "Abo", beenden: "Firma verlassen oder löschen" };
export const dynamic = "force-dynamic";

export default async function Firma({ searchParams }: { searchParams: Promise<{ firma?: string; ansicht?: string }> }) {
  const user = await requireUser();
  const { firma, ansicht } = await searchParams;
  const data = await asUser(getPool(), user.id, async (c) => {
    const memberships = await getMemberships(c, user.id);
    const current = memberships.find((m) => m.companyId === firma) ?? memberships[0];
    if (!current) return { memberships, current: null };
    const lead = current.role !== "employee";
    return {
      memberships, current,
      company: await getCompany(c, current.companyId),
      locations: await listLocationInfos(c, current.companyId),
      extras: await listHolidayOptions(c, current.companyId),
      members: lead ? await listMembers(c, current.companyId) : [],
      invites: lead ? await listInvitations(c, current.companyId) : [],
      terminals: lead ? await listTerminals(c, current.companyId) : [],
    };
  });
  const { memberships, current } = data;
  if (!current || !("company" in data) || !data.company) {
    return (
      <>
        <h1>Firma</h1>
        <section className="card"><h2>Neue Firma anlegen</h2>
          <ActionForm action={createCompanyAction} submit="Firma anlegen">
            <label htmlFor="newname">Firmenname</label>
            <input id="newname" name="name" maxLength={120} required />
          </ActionForm>
        </section>
      </>
    );
  }
  const { company, locations, members, invites, extras, terminals } = data;
  const owner = current.role === "owner";
  const lead = current.role !== "employee";
  const others = members.filter((m) => m.userId !== user.id);
  const tabs = [["allgemein", "Allgemein"], ["standorte", "Standorte"], ["feiertage", "Feiertage"], ...(lead ? [["team", "Team"], ["terminals", "Terminals"]] : []), ...(owner ? [["abo", "Abo"]] : []), ["beenden", "Beenden"]] as const;
  const view = tabs.some(([k]) => k === ansicht) ? ansicht! : "allgemein";
  return (
    <>
      <Link className="back-link" href={`/app/einstellungen?firma=${company.id}`}><Icon name="chevron" />Einstellungen</Link>
      <h1>{TITLES[view] ?? company.name}</h1>
      {view === "allgemein" && <p className="muted row" style={{ gap: ".5rem" }}>{company.name} · Ihre Rolle: <span className="badge">{ROLE_LABEL[current.role]}</span></p>}
      {memberships.length > 1 && (
        <nav className="row" aria-label="Firma wählen" style={{ marginBottom: "1rem" }}>
          {memberships.map((m) => (
            <Link key={m.companyId} className="btn small" href={`/app/firma?firma=${m.companyId}`} aria-current={m.companyId === current.companyId}>{m.companyName}</Link>
          ))}
        </nav>
      )}
      {view === "allgemein" && (
        <>
        <div className="grid">
        <section className="card">
          <h2>Firmendaten</h2>
          {owner ? (
            <ActionForm action={updateCompanyAction} submit="Speichern">
              <input type="hidden" name="companyId" value={company.id} />
              <label htmlFor="c-name">Firmenname</label>
              <input id="c-name" name="name" defaultValue={company.name} maxLength={120} required />
              <label htmlFor="c-street">Straße und Nummer</label>
              <input id="c-street" name="street" defaultValue={company.street} maxLength={120} autoComplete="off" />
              <div className="row" style={{ gap: ".75rem", alignItems: "flex-start" }}>
                <div style={{ flex: "0 0 7rem" }}><label htmlFor="c-zip">PLZ</label><input id="c-zip" name="zip" defaultValue={company.zip} maxLength={10} inputMode="numeric" autoComplete="off" /></div>
                <div style={{ flex: 1 }}><label htmlFor="c-city">Ort</label><input id="c-city" name="city" defaultValue={company.city} maxLength={80} autoComplete="off" /></div>
              </div>
              <label htmlFor="c-phone">Telefon</label>
              <input id="c-phone" name="phone" type="tel" defaultValue={company.phone} maxLength={40} autoComplete="off" />
              <label htmlFor="c-state">Bundesland (gilt für Feiertage, wenn der Standort keins hat)</label>
              <select id="c-state" name="state" defaultValue={company.state}>
                <option value="">Nicht angegeben</option>
                {Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </ActionForm>
          ) : (
            <ul className="list">
              <li><span className="muted">Anschrift</span><br />{[company.street, [company.zip, company.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}</li>
              <li><span className="muted">Telefon</span><br />{company.phone || "–"}</li>
              <li><span className="muted">Bundesland</span><br />{STATES[company.state] ?? "–"}</li>
            </ul>
          )}
        </section>

        </div>
        <ul className="settings-list" style={{ marginTop: "1rem" }}><li><Link href={`/app/firma?firma=${company.id}&ansicht=beenden`}><span className="settings-text"><strong>Firma verlassen oder löschen</strong><small>Gefahrenzone</small></span><span className="settings-go"><Icon name="chevron" /></span></Link></li></ul>
        </>
      )}
      {view === "standorte" && (
        <div className="grid">
        <section className="card">
          <h2>Standorte</h2>
          {locations.length === 0 && <p className="muted">Noch kein Standort.</p>}
          <ul className="list">
            {locations.map((l) => (
              <li key={l.id}>
                {lead ? (
                  <ActionForm action={updateLocationAction} submit="Speichern">
                    <input type="hidden" name="companyId" value={company.id} />
                    <input type="hidden" name="id" value={l.id} />
                    <label htmlFor={`ln-${l.id}`}>Name</label>
                    <input id={`ln-${l.id}`} name="name" defaultValue={l.name} maxLength={80} required />
                    <label htmlFor={`la-${l.id}`}>Adresse</label>
                    <input id={`la-${l.id}`} name="address" defaultValue={l.address} maxLength={200} autoComplete="off" />
                    <label htmlFor={`ls-${l.id}`}>Bundesland (Feiertage)</label>
                    <select id={`ls-${l.id}`} name="state" defaultValue={l.state}>
                      <option value="">Wie Firma{company.state ? ` (${STATES[company.state]})` : ""}</option>
                      {Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </ActionForm>
                ) : (
                  <span>{l.name}{l.address && <span className="muted"> · {l.address}</span>}{l.state && <span className="muted"> · {STATES[l.state]}</span>}</span>
                )}
              </li>
            ))}
          </ul>
          {lead && (
            <>
              <h3 style={{ marginTop: "1rem" }}>Standort hinzufügen</h3>
              <ActionForm action={addLocationAction} submit="Standort anlegen">
                <input type="hidden" name="companyId" value={company.id} />
                <label htmlFor="nl-name">Name</label>
                <input id="nl-name" name="name" maxLength={80} required />
                <label htmlFor="nl-addr">Adresse (optional)</label>
                <input id="nl-addr" name="address" maxLength={200} autoComplete="off" />
                <label htmlFor="nl-state">Bundesland (Feiertage)</label>
                <select id="nl-state" name="state" defaultValue="">
                  <option value="">Wie Firma{company.state ? ` (${STATES[company.state]})` : ""}</option>
                  {Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </ActionForm>
              <p className="muted hint">Standorte löschen Sie weiterhin im Dienstplan.</p>
            </>
          )}
        </section>

        </div>
      )}
      {view === "feiertage" && (
        <div className="grid">
        <section className="card">
          <h2>Feiertage</h2>
          <p className="muted">Die gesetzlichen Feiertage richten sich nach dem Bundesland des Standorts der Person. Ohne Standort gilt das Bundesland der Firma{company.state ? ` (${STATES[company.state]})` : ", hier noch nicht angegeben, es gelten dann nur bundesweite Feiertage"}.</p>
          {lead ? (
            <ActionForm action={setHolidayOptionsAction} submit="Speichern">
              <input type="hidden" name="companyId" value={company.id} />
              <p className="muted hint" style={{ margin: 0 }}>Zusätzlich frei (für alle Standorte):</p>
              <div className="check-list">
                {EXTRA_DAYS.map((d) => (
                  <label key={d.key}><input type="checkbox" name="extra" value={d.key} defaultChecked={extras.has(d.key)} /><span>{d.label}<br /><span className="muted hint" style={{ fontWeight: 400 }}>{d.hint}</span></span></label>
                ))}
              </div>
            </ActionForm>
          ) : (
            <p>{extras.size ? `Zusätzlich frei: ${EXTRA_DAYS.filter((d) => extras.has(d.key)).map((d) => d.label).join(", ")}` : "Keine Zusatztage."}</p>
          )}
        </section>

        </div>
      )}
      {view === "team" && (
        <div className="grid">
        {(
          <section className="card">
            <h2>Mitglieder</h2>
            <ul className="list">
              {members.map((m) => (
                <li key={m.userId} className="row between">
                  <span>{m.name}<br /><span className="muted">{m.email}</span></span>
                  <span className="row">
                    {canChangeRole(current.role) ? (
                      <ActionForm action={changeRoleAction} submit="" className="row">
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <select name="role" defaultValue={m.role} aria-label={`Rolle von ${m.name}`}>
                          {(["owner", "manager", "employee"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        <button className="small">Ändern</button>
                      </ActionForm>
                    ) : <span className="badge">{ROLE_LABEL[m.role]}</span>}
                    {m.userId !== user.id && canRemove(current.role, m.role) && (
                      <ActionForm action={removeMemberAction} submit="">
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="userId" value={m.userId} />
                        <button className="small danger">Entfernen</button>
                      </ActionForm>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {canInvite(current.role, "employee") && (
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
            <p className="muted">Die Einladung geht per E-Mail raus. Den Link können Sie auch selbst weitergeben (7 Tage gültig).</p>
            {invites.length > 0 && (
              <>
                <h2 style={{ marginTop: "1rem" }}>Offene Einladungen</h2>
                <ul className="list">
                  {invites.map((i) => (
                    <li key={i.id} className="row between">
                      <span>{i.email} <span className="badge">{ROLE_LABEL[i.role]}</span></span>
                      <ActionForm action={revokeInviteAction} submit="">
                        <input type="hidden" name="companyId" value={current.companyId} />
                        <input type="hidden" name="id" value={i.id} />
                        <button className="small danger">Zurückziehen</button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        <section className="card">
          <h2>Mitarbeiter, Stunden und Urlaub</h2>
          <p className="muted">Stammdaten, Wochenstunden und Urlaubstage je Person.</p>
          <div className="row"><Link className="btn" href={`/app/mitarbeiter?firma=${company.id}`}>Mitarbeiter öffnen</Link></div>
        </section>
        {owner && others.length > 0 && (
          <section className="card">
            <h2>Inhaberschaft übergeben</h2>
            <p className="muted">Die gewählte Person wird Inhaber. Sie selbst werden Leitung.</p>
            <ActionForm action={transferOwnershipAction} submit="" hold="Übergeben (halten)">
              <input type="hidden" name="companyId" value={company.id} />
              <label htmlFor="to">Neue Inhaberin / neuer Inhaber</label>
              <select id="to" name="userId" required defaultValue="">
                <option value="" disabled>Person wählen</option>
                {others.map((m) => <option key={m.userId} value={m.userId}>{m.name} ({ROLE_LABEL[m.role]})</option>)}
              </select>
            </ActionForm>
          </section>
        )}

        </div>
      )}
      {view === "terminals" && lead && (
        <div className="grid">
          <section className="card">
            <h2>Terminals (Tablet-Stempeluhr)</h2>
            <p className="muted">Ein Tablet im Betrieb zeigt einen QR-Code. Er gilt nur einmal und 2 Minuten. Mitarbeiter scannen ihn mit dem eigenen Handy (angemeldet) und bestätigen. Die Zeit setzt der Server.</p>
            <ul className="list">
              {terminals.map((t) => (
                <li key={t.id}>
                  <div className="row between">
                    <span>{t.name}{t.locationId && <span className="muted"> · {locations.find((l) => l.id === t.locationId)?.name}</span>}<br />
                      <span className="muted hint">{t.revoked ? "Gesperrt" : t.pairing ? "Wartet auf Kopplung" : t.lastSeenAt ? `Zuletzt aktiv ${t.lastSeenAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}` : "Noch nie aktiv"}</span></span>
                    <span className="row">
                      {!t.revoked && (
                        <ActionForm action={revokeTerminalAction} submit="">
                          <input type="hidden" name="companyId" value={company.id} /><input type="hidden" name="id" value={t.id} />
                          <button className="small">Sperren</button>
                        </ActionForm>
                      )}
                      <ActionForm action={deleteTerminalAction} submit="">
                        <input type="hidden" name="companyId" value={company.id} /><input type="hidden" name="id" value={t.id} />
                        <button className="small danger">Löschen</button>
                      </ActionForm>
                    </span>
                  </div>
                  {!t.revoked && (
                    <>
                      <ActionForm action={newPairingAction} submit="Neu koppeln" quiet>
                        <input type="hidden" name="companyId" value={company.id} /><input type="hidden" name="id" value={t.id} />
                      </ActionForm>
                      <details style={{ marginTop: ".5rem" }}>
                        <summary>PIN-Stempeln: {t.pinEnabled ? "an" : "aus"}</summary>
                        <ActionForm action={setTerminalPinAction} submit="Speichern">
                          <input type="hidden" name="companyId" value={company.id} /><input type="hidden" name="id" value={t.id} />
                          <div className="days-check"><label><input type="checkbox" name="on" defaultChecked={t.pinEnabled} />Am Tablet mit PIN stempeln erlauben</label></div>
                          <p className="muted hint" style={{ margin: 0 }}>Für Leute ohne Smartphone. Jede Person bekommt eine sechsstellige PIN (unter Mitarbeiter oder im eigenen Konto erzeugt, nur einmal sichtbar). Eine PIN ist schwächer als der QR-Code: Jemand kann zusehen. Nach 5 Fehlversuchen ist das Terminal 15 Minuten für PINs gesperrt, der QR-Code geht weiter.</p>
                        </ActionForm>
                      </details>
                      <details style={{ marginTop: ".5rem" }}>
                        <summary>Standortprüfung: {t.geoMode === "off" ? "aus" : t.geoMode === "hinweis" ? "Hinweis" : "Pflicht"}{t.geoMode !== "off" && ` (${t.geoRadius} m)`}</summary>
                        <ActionForm action={saveTerminalGeoAction} submit="Speichern">
                          <input type="hidden" name="companyId" value={company.id} /><input type="hidden" name="id" value={t.id} />
                          <label htmlFor={`gm-${t.id}`}>Modus</label>
                          <select id={`gm-${t.id}`} name="mode" defaultValue={t.geoMode}>
                            <option value="off">Aus</option>
                            <option value="hinweis">Hinweis: Eintrag wird markiert, wenn die Person nicht am Terminal war</option>
                            <option value="pflicht">Pflicht: Stempeln nur am Terminal</option>
                          </select>
                          <label htmlFor={`gr-${t.id}`}>Radius (Meter)</label>
                          <input id={`gr-${t.id}`} name="radius" inputMode="numeric" defaultValue={t.geoRadius} />
                          <GeoPick />
                          <p className="muted hint" style={{ margin: 0 }}>{t.geoSet ? "Ein Standort ist gespeichert." : "Noch kein Standort."} Öffnen Sie diese Seite am Terminal und übernehmen Sie dort den Standort. Das Handy der Person schickt seine Position nur zum Vergleich, sie wird nicht gespeichert. Die Position kommt vom Gerät und lässt sich fälschen: Das ist ein Hinweis, kein Beweis. Zeigen Sie das Ihrem Betriebsrat, wenn es einen gibt.</p>
                        </ActionForm>
                      </details>
                    </>
                  )}
                </li>
              ))}
              {terminals.length === 0 && <li className="muted">Noch kein Terminal.</li>}
            </ul>
          </section>
          <section className="card">
            <h2>Terminal anlegen</h2>
            <ActionForm action={createTerminalAction} submit="Terminal anlegen">
              <input type="hidden" name="companyId" value={company.id} />
              <label htmlFor="tn">Name (z. B. Eingang)</label>
              <input id="tn" name="name" required maxLength={60} />
              {locations.length > 0 && (
                <>
                  <label htmlFor="tl">Standort</label>
                  <select id="tl" name="locationId" defaultValue=""><option value="">Ohne Standort</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                </>
              )}
            </ActionForm>
            <p className="muted hint">Danach erscheint ein Link, der nur einmal und 30 Minuten gilt. Öffnen Sie ihn auf dem Tablet. Das Tablet zeigt dann dauerhaft den QR-Code unter <code>/terminal</code>. Gesperrte oder gelöschte Terminals hören sofort auf.</p>
          </section>
        </div>
      )}
      {view === "abo" && (
        <div className="grid">
        {owner && (
          <section className="card">
            <h2>Abo und Rechnungen</h2>
            <p className="muted">Tarif, Testphase und Rechnungen der Firma.</p>
            <div className="row"><Link className="btn primary" href={`/abo?firma=${company.id}`}>Zum Abo</Link></div>
          </section>
        )}
        </div>
      )}
      {view === "beenden" && (
        <div className="grid">
        <section className="card">
          <h2>Firma verlassen</h2>
          <p className="muted">Ihre erfassten Zeiten bleiben bei der Firma. Sie sehen die Firma danach nicht mehr. Als einziger Inhaber müssen Sie die Firma erst übergeben.</p>
          <ActionForm action={leaveCompanyAction} submit="" hold="Verlassen (halten)">
            <input type="hidden" name="companyId" value={company.id} />
          </ActionForm>
        </section>

        {owner && (
          <section className="card">
            <h2>Firma löschen</h2>
            <p className="muted">Löscht die Firma mit allen Zeiten, Schichten und Mitgliedschaften. Das geht nicht rückgängig. Laden Sie vorher die Monatsnachweise unter „Monat“ herunter.</p>
            <ActionForm action={deleteCompanyAction} submit="" hold="Firma löschen (halten)">
              <input type="hidden" name="companyId" value={company.id} />
              <label htmlFor="dc-name">Zur Sicherheit den Firmennamen eintippen</label>
              <input id="dc-name" name="confirm" autoComplete="off" required />
              <label htmlFor="dc-pw">Passwort</label>
              <input id="dc-pw" name="password" type="password" autoComplete="current-password" required />
            </ActionForm>
          </section>
        )}

        </div>
      )}
    </>
  );
}
