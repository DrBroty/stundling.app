import { FilterForm } from "@/components/FilterForm";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pickCompany } from "@/lib/access";
import { canSeeMembers } from "@/lib/roles";
import { listAreas } from "@/lib/areas";
import { listLocations, listMyUpcoming, listPeople, listShifts, listTemplates, shiftMinutes } from "@/lib/plan";
import { addDays, fmtDay, fmtTime, isoWeek, localDay, mondayOf, WEEKDAY_SHORT, weekday } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { PlanBoard, type BoardShift } from "@/components/PlanBoard";
import { ShiftFields } from "@/components/ShiftFields";
import {
  copyWeekAction, createLocationAction, createShiftAction, createTemplateAction, deleteLocationAction, deleteTemplateAction, publishWeekAction,
} from "../../plan-actions";
import { ZeitNav } from "../zeit/nav";
import { coverage, freeSpringers, requiredStaff, type StaffShift } from "@/lib/staffing";
import { listRules, listStaffInfo } from "@/lib/rules";
import { closedBy, KIND_LABEL, listClosures } from "@/lib/closures";
import { createClosureAction, deleteClosureAction } from "../../plan-actions";
import { absentShifts, teamAbsences } from "@/lib/absence";
import { applyPatternAction, createPatternAction, createRuleAction, deletePatternAction, deleteRuleAction } from "../../plan-actions";
import { listPatterns, patternLabel } from "@/lib/patterns";
import { listSwaps, SWAP_LABEL } from "@/lib/swap";
import { decideSwapAction, offerSwapAction, takeSwapAction, withdrawSwapAction } from "../../plan-actions";

const VIEWS = [["plan", "Plan"], ["schicht", "Schicht anlegen"], ["woche", "Woche"], ["vorlagen", "Vorlagen"], ["modelle", "Schichtmodelle"], ["besetzung", "Besetzung"], ["orte", "Standorte"]] as const;

const ABSENT_LABEL = { urlaub: "Urlaub", sonder: "Sonderurlaub", ausgleich: "Ausgleich", krank: "Krank" } as const;

export const metadata = { title: "Dienstplan" };
export const dynamic = "force-dynamic";

const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const dtf = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ firma?: string; woche?: string; ort?: string; ansicht?: string; tage?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const today = localDay(now);
  const monday = mondayOf(sp.woche && dayRe.test(sp.woche) ? sp.woche : today);

  const data = await asUser(getPool(), user.id, async (c) => {
    const { memberships, current } = await pickCompany(c, user.id, sp.firma);
    if (!current) return null;
    const lead = canSeeMembers(current.role);
    const locations = await listLocations(c, current.companyId);
    const ort = locations.find((l) => l.id === sp.ort)?.id ?? null;
    const [people, shifts, templates, mine] = await Promise.all([
      listPeople(c, current.companyId),
      listShifts(c, current.companyId, monday, 7, ort),
      lead ? listTemplates(c, current.companyId) : Promise.resolve([]),
      listMyUpcoming(c, user.id, now, 8),
    ]);
    const away = new Map((await absentShifts(c, current.companyId, monday, addDays(monday, 6))).map((a) => [a.shiftId, ABSENT_LABEL[a.kind]]));
    const swaps = await listSwaps(c, current.companyId, now);
    const areas = await listAreas(c, current.companyId);
    const besetzung = lead && sp.ansicht === "besetzung"
      ? {
          rules: await listRules(c, current.companyId),
          info: await listStaffInfo(c, current.companyId),
          shifts: await listShifts(c, current.companyId, addDays(monday, -1), 8, null), // ab Sonntag: Nachtschicht in den Montag
          away: await teamAbsences(c, current.companyId, monday, addDays(monday, 6)),
          closures: await listClosures(c, current.companyId, addDays(monday, -7), addDays(monday, 120)),
        }
      : null;
    const modelle = lead && sp.ansicht === "modelle" ? await listPatterns(c, current.companyId) : [];
    return { memberships, current, lead, locations, ort, people, shifts, templates, mine, besetzung, modelle, swaps, areas, away };
  });
  if (!data) return <div className="card"><p>Sie gehören noch zu keiner Firma. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, lead, locations, ort, people, shifts, templates, mine, besetzung, modelle, swaps, areas, away: awayShifts } = data;
  const view = lead && VIEWS.some(([k]) => k === sp.ansicht) ? sp.ansicht! : "plan";

  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => ({
    day: d, label: `${WEEKDAY_SHORT[weekday(d)]} ${d.slice(8)}.${d.slice(5, 7)}.`, today: d === today,
  }));
  const board: BoardShift[] = shifts.map((s) => ({
    id: s.id, userId: s.userId, day: localDay(s.startsAt), start: fmtTime(s.startsAt), end: fmtTime(s.endsAt), minutes: shiftMinutes(s),
    title: s.title, location: s.locationId ? (locName.get(s.locationId) ?? "") : "", published: s.published, away: awayShifts.get(s.id),
  }));
  const minutesOf = (uid: string | null) => board.filter((s) => s.userId === uid).reduce((a, s) => a + s.minutes, 0);
  // Leitung sieht alle Personen; Mitarbeiter nur Personen mit Schichten in dieser Woche (und sich selbst)
  const shown = lead ? people : people.filter((p) => p.userId === user.id || board.some((s) => s.userId === p.userId));
  const rows = [
    { userId: null as string | null, name: "Offen", minutes: 0 },
    ...shown.map((p) => ({ userId: p.userId as string | null, name: p.userId === user.id ? `${p.name} (ich)` : p.name, minutes: minutesOf(p.userId) })),
  ].filter((r) => r.userId !== null || lead || board.some((s) => s.userId === null));

  const q = (extra: Record<string, string | null>) => {
    const p = new URLSearchParams({ firma: current.companyId, woche: monday });
    if (ort) p.set("ort", ort);
    if (view !== "plan") p.set("ansicht", view);
    for (const [k, v] of Object.entries(extra)) { if (v === null) p.delete(k); else p.set(k, v); }
    return `/app/plan?${p}`;
  };
  const drafts = board.filter((s) => !s.published).length;

  return (
    <>
      <h1>Dienstplan</h1>
      <ZeitNav active="plan" companyId={current.companyId} lead={lead} />
      {lead && (
        <nav className="subtabs" aria-label="Dienstplan Bereiche">
          {VIEWS.map(([k, label]) => <Link key={k} href={q({ ansicht: k === "plan" ? null : k })} aria-current={view === k ? "page" : undefined}>{label}</Link>)}
        </nav>
      )}

      {view === "plan" && (
        <>
      {locations.length > 0 && (
        <FilterForm className="row" style={{ marginBottom: ".75rem" }}>
          <input type="hidden" name="firma" value={current.companyId} />
          <input type="hidden" name="woche" value={monday} />
          <label htmlFor="ort" style={{ margin: 0 }}>Standort</label>
          <select id="ort" name="ort" defaultValue={ort ?? ""}>
            <option value="">Alle</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </FilterForm>
      )}

      <PlanBoard companyId={current.companyId} days={days} rows={rows} shifts={board} canEdit={lead} woche={monday} people={lead ? people : undefined} locations={lead ? locations : undefined} templates={lead ? templates : undefined} ort={ort} areaDefs={areas}
        bar={{ label: `KW ${isoWeek(monday)} · ${fmtDay(monday)} – ${fmtDay(addDays(monday, 6))}`, prev: q({ woche: addDays(monday, -7) }), next: q({ woche: addDays(monday, 7) }), today: q({ woche: today }), publish: lead ? q({ ansicht: "woche" }) : undefined, copy: lead ? q({ ansicht: "woche" }) : undefined, drafts }} />

      {lead && (
        <p className="muted hint">
          {drafts > 0 ? `${drafts} Entwurf${drafts === 1 ? "" : "e"} in dieser Woche: Mitarbeiter sehen sie erst nach dem Veröffentlichen.` : board.length ? "Alle Schichten dieser Woche sind veröffentlicht." : "Diese Woche ist noch leer."}
        </p>
      )}

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Meine nächsten Schichten</h2>
        {mine.length === 0 && <p className="muted">Noch nichts veröffentlicht.</p>}
        <ul className="list">
          {mine.map((s) => {
            const running = swaps.find((w) => w.shiftId === s.id && (w.status === "offen" || w.status === "angenommen"));
            return (
              <li key={s.id}>
                {dtf.format(s.startsAt)} – {fmtTime(s.endsAt)}{s.title && <> · {s.title}</>}{s.locationId && locName.get(s.locationId) && <span className="muted"> · {locName.get(s.locationId)}</span>}
                {running ? (
                  <span className="muted"> · Tausch: {SWAP_LABEL[running.status]}{running.toName && <> ({running.toName})</>}</span>
                ) : (
                  <details style={{ marginTop: ".25rem" }}>
                    <summary>Zum Tausch anbieten</summary>
                    <ActionForm action={offerSwapAction} submit="Anbieten">
                      <input type="hidden" name="shiftId" value={s.id} />
                      <label htmlFor={`to-${s.id}`}>An wen?</label>
                      <select id={`to-${s.id}`} name="toUser" defaultValue="">
                        <option value="">Alle Kollegen</option>
                        {people.filter((p) => p.userId !== user.id).map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
                      </select>
                      <label htmlFor={`sn-${s.id}`}>Notiz (freiwillig)</label>
                      <input id={`sn-${s.id}`} name="note" maxLength={300} />
                    </ActionForm>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {swaps.some((w) => w.status === "offen" || w.status === "angenommen" || w.fromUser === user.id || w.toUser === user.id) && (
        <section className="card" style={{ marginTop: "1rem" }}>
          <h2>Schichttausch</h2>
          <ul className="list">
            {swaps.map((w) => {
              const mineOffer = w.fromUser === user.id;
              const forMe = w.status === "offen" && !mineOffer && (w.toUser === null || w.toUser === user.id);
              const involved = w.fromUser === user.id || w.toUser === user.id;
              const decidable = lead && w.status === "angenommen" && (current.role === "owner" || !involved);
              if (!(w.status === "offen" || w.status === "angenommen" || involved)) return null;
              return (
                <li key={w.id}>
                  <strong>{dtf.format(w.startsAt)} – {fmtTime(w.endsAt)}</strong>{w.title && <> · {w.title}</>}<br />
                  <span className="muted">{mineOffer ? "Von Ihnen" : w.fromName}{w.toName ? ` an ${w.toUser === user.id ? "Sie" : w.toName}` : w.status === "offen" ? " an alle" : ""} · {SWAP_LABEL[w.status]}{w.note && <> · {w.note}</>}{w.decisionNote && <> · {w.decisionNote}</>}</span>
                  <div className="row">
                    {forMe && <ActionForm action={takeSwapAction} submit="Übernehmen"><input type="hidden" name="id" value={w.id} /></ActionForm>}
                    {forMe && w.toUser === user.id && <ActionForm action={withdrawSwapAction} submit="Ablehnen" quiet><input type="hidden" name="id" value={w.id} /></ActionForm>}
                    {(mineOffer || (w.status === "angenommen" && w.toUser === user.id)) && (w.status === "offen" || w.status === "angenommen") && (
                      <ActionForm action={withdrawSwapAction} submit={mineOffer ? "Zurückziehen" : "Doch nicht"} quiet><input type="hidden" name="id" value={w.id} /></ActionForm>
                    )}
                    {decidable && (
                      <>
                        <ActionForm action={decideSwapAction} submit="Genehmigen"><input type="hidden" name="id" value={w.id} /><input type="hidden" name="decision" value="ja" /></ActionForm>
                        <ActionForm action={decideSwapAction} submit="Ablehnen" quiet><input type="hidden" name="id" value={w.id} /><input type="hidden" name="decision" value="nein" /></ActionForm>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
        </>
      )}

      {view === "schicht" && (
        <div className="stack narrowcol">
          <section className="card">
            <h2>Schicht anlegen</h2>
            <ActionForm action={createShiftAction} submit="Schicht anlegen">
              <input type="hidden" name="companyId" value={current.companyId} />
              <ShiftFields v={{ day: monday, start: "08:00", end: "16:00", breakMinutes: 30, userId: "", locationId: ort ?? "", title: "", note: "" }} people={people} locations={locations} templates={templates} areas={areas.map((a) => a.name)} />
              <fieldset style={{ border: 0, padding: 0, margin: ".75rem 0 0" }}>
                <legend style={{ fontWeight: 600, padding: 0 }}>Wiederholen (freiwillig)</legend>
                <div className="days-check">
                  {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                    <label key={w}><input type="checkbox" name="wd" value={w} />{WEEKDAY_SHORT[w]}</label>
                  ))}
                </div>
                <label htmlFor="untilDay">bis einschließlich</label>
                <input id="untilDay" name="untilDay" type="date" />
                <p className="muted hint">Legt die Schicht an allen gewählten Wochentagen ab dem Datum oben an (höchstens ein Jahr).</p>
              </fieldset>
            </ActionForm>
          </section>
        </div>
      )}

      {view === "woche" && (
        <div className="stack narrowcol">
          <section className="card">
              <h2>Veröffentlichen</h2>
              <p className="muted hint" style={{ marginTop: 0 }}>Gilt für KW {isoWeek(monday)}{ort ? " und den gewählten Standort" : ""}. Entwürfe sieht nur die Leitung.</p>
              <div className="row">
                <ActionForm action={publishWeekAction} submit="Woche veröffentlichen">
                  <input type="hidden" name="companyId" value={current.companyId} />
                  <input type="hidden" name="woche" value={monday} />
                  <input type="hidden" name="ort" value={ort ?? ""} />
                  <input type="hidden" name="publish" value="1" />
                </ActionForm>
                <ActionForm action={publishWeekAction} submit="Zurücknehmen" quiet>
                  <input type="hidden" name="companyId" value={current.companyId} />
                  <input type="hidden" name="woche" value={monday} />
                  <input type="hidden" name="ort" value={ort ?? ""} />
                  <input type="hidden" name="publish" value="0" />
                </ActionForm>
              </div>
            </section>
          <section className="card">
              <h2>Woche kopieren</h2>
              <ActionForm action={copyWeekAction} submit="Kopieren">
                <input type="hidden" name="companyId" value={current.companyId} />
                <input type="hidden" name="woche" value={monday} />
                <input type="hidden" name="ort" value={ort ?? ""} />
                <label htmlFor="target">In die Woche ab (Montag)</label>
                <input id="target" name="target" type="date" required defaultValue={addDays(monday, 7)} />
                <label htmlFor="weeks">Anzahl Wochen</label>
                <input id="weeks" name="weeks" type="number" min={1} max={12} defaultValue={1} required />
                <p className="muted hint">Kopien sind Entwürfe. Überschneidet sich eine Person, wird die Schicht offen angelegt.</p>
              </ActionForm>
            </section>
        </div>
      )}

      {view === "vorlagen" && (
        <div className="stack narrowcol">
          <section className="card">
              <h2>Vorlagen</h2>
              <ul className="list">
                {templates.map((t) => (
                  <li key={t.id} className="row between">
                    <span>{t.name} <span className="muted">{t.start}–{t.end}, Pause {t.breakMinutes} min</span></span>
                    <ActionForm action={deleteTemplateAction} submit="">
                      <input type="hidden" name="companyId" value={current.companyId} />
                      <input type="hidden" name="id" value={t.id} />
                      <button className="small danger">Löschen</button>
                    </ActionForm>
                  </li>
                ))}
                {templates.length === 0 && <li className="muted">Noch keine Vorlage.</li>}
              </ul>
              <ActionForm action={createTemplateAction} submit="Vorlage anlegen">
                <input type="hidden" name="companyId" value={current.companyId} />
                <label htmlFor="t-name">Name (z. B. Frühdienst)</label>
                <input id="t-name" name="name" required maxLength={80} />
                <div className="two">
                  <div><label htmlFor="t-start">Von</label><input id="t-start" name="start" type="time" required defaultValue="06:00" /></div>
                  <div><label htmlFor="t-end">Bis</label><input id="t-end" name="end" type="time" required defaultValue="14:00" /></div>
                </div>
                <label htmlFor="t-break">Pause in Minuten</label>
                <input id="t-break" name="breakMinutes" type="number" min={0} max={600} defaultValue={30} required />
                {locations.length > 0 && (
                  <>
                    <label htmlFor="t-loc">Standort</label>
                    <select id="t-loc" name="locationId" defaultValue=""><option value="">Ohne Standort</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  </>
                )}
              </ActionForm>
            </section>
        </div>
      )}

      {view === "modelle" && (() => {
        const tplName = new Map(templates.map((t) => [t.id, t.name]));
        const len = [7, 14, 21, 28].includes(Number(sp.tage)) ? Number(sp.tage) : 7;
        const base = `/app/plan?firma=${current.companyId}&ansicht=modelle`;
        return (
          <div className="stack narrowcol">
            <section className="card">
              <h2>Schichtmodelle</h2>
              <p className="muted">Ein Muster aus Vorlagen, das sich wiederholt, z. B. Früh, Früh, Spät, Spät, frei. Es legt Entwürfe an, die Sie danach prüfen und veröffentlichen.</p>
              <ul className="list">
                {modelle.map((m) => (
                  <li key={m.id} className="row between">
                    <span>{m.name} <span className="muted">{m.length} Tage: {patternLabel(m, tplName)}</span></span>
                    <ActionForm action={deletePatternAction} submit="">
                      <input type="hidden" name="companyId" value={current.companyId} />
                      <input type="hidden" name="id" value={m.id} />
                      <button className="small danger">Löschen</button>
                    </ActionForm>
                  </li>
                ))}
                {modelle.length === 0 && <li className="muted">Noch kein Schichtmodell.</li>}
              </ul>
            </section>
            {modelle.length > 0 && (
              <section className="card">
                <h2>Auf Person anwenden</h2>
                <ActionForm action={applyPatternAction} submit="Schichten anlegen">
                  <input type="hidden" name="companyId" value={current.companyId} />
                  <label htmlFor="a-pat">Modell</label>
                  <select id="a-pat" name="patternId" required>{modelle.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                  <label htmlFor="a-user">Person</label>
                  <select id="a-user" name="userId" required>{people.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}</select>
                  <div className="two">
                    <div><label htmlFor="a-start">Muster-Tag 1 am</label><input id="a-start" name="startDay" type="date" required defaultValue={monday} /></div>
                    <div><label htmlFor="a-weeks">Wochen</label><input id="a-weeks" name="weeks" type="number" min={1} max={52} defaultValue={4} required /></div>
                  </div>
                </ActionForm>
              </section>
            )}
            <section className="card">
              <h2>Neues Modell</h2>
              {templates.length === 0 ? (
                <p className="muted">Legen Sie zuerst unter „Vorlagen“ Schichten an.</p>
              ) : (
                <>
                  <p className="muted">Länge:{" "}
                    {[7, 14, 21, 28].map((n) => (
                      <Link key={n} href={`${base}&tage=${n}`} aria-current={n === len ? "true" : undefined} style={{ marginRight: 8, fontWeight: n === len ? 700 : 400 }}>{n} Tage</Link>
                    ))}
                  </p>
                  <ActionForm action={createPatternAction} submit="Modell anlegen" key={len}>
                    <input type="hidden" name="companyId" value={current.companyId} />
                    <input type="hidden" name="length" value={len} />
                    <label htmlFor="p-name">Name (z. B. Wechsel Früh/Spät)</label>
                    <input id="p-name" name="name" required maxLength={80} />
                    {Array.from({ length: len }, (_, i) => (
                      <div key={i}>
                        <label htmlFor={`p-d${i}`}>Tag {i + 1} ({WEEKDAY_SHORT[(i + 1) % 7]} in Woche 1)</label>
                        <select id={`p-d${i}`} name={`d${i}`} defaultValue="">
                          <option value="">frei</option>
                          {templates.map((t) => <option key={t.id} value={t.id}>{t.name} {t.start}–{t.end}</option>)}
                        </select>
                      </div>
                    ))}
                  </ActionForm>
                </>
              )}
            </section>
          </div>
        );
      })()}

      {view === "besetzung" && besetzung && (() => {
        const { rules, info, away, closures } = besetzung;
        const closed = (loc: string | null, day: string) => closedBy(closures, loc, day)?.name ?? null;
        const staff: StaffShift[] = besetzung.shifts.map((s) => ({ userId: s.userId, start: s.startsAt, end: s.endsAt, locationId: s.locationId }));
        const absentOn = (d: string) => new Set(away.filter((a) => a.from <= d && a.to >= d).map((a) => a.userId));
        const cells = rules.map((r) => ({ r, days: days.map((d) => ({ d, c: coverage(r, d.day, staff, { qualified: info.qualified, absent: absentOn(d.day), closed }) })) }));
        const problems = cells.flatMap(({ r, days: ds }) => ds.flatMap(({ d, c }) => c.gaps.map((g) => ({ r, d, g }))));
        return (
          <>
            <div className="week-nav">
              <Link className="btn small" href={q({ woche: addDays(monday, -7) })}><Icon name="back" size={18} />Vorwoche</Link>
              <strong>KW {isoWeek(monday)} · {fmtDay(monday)} – {fmtDay(addDays(monday, 6))}</strong>
              <Link className="btn small" href={q({ woche: addDays(monday, 7) })}>Folgewoche<Icon name="chevron" size={18} /></Link>
            </div>
            {rules.length === 0 ? (
              <p className="muted">Noch keine Regel. Legen Sie unten fest, wie viele Kinder (oder Bewohner) in welcher Zeit betreut werden und wie viele je Kraft. Der Plan zeigt dann Lücken.</p>
            ) : (
              <>
                <div className="card tablewrap">
                  <table>
                    <thead><tr><th>Regel</th>{days.map((d) => <th key={d.day} className={d.today ? "today" : undefined}>{d.label}</th>)}</tr></thead>
                    <tbody>
                      {cells.map(({ r, days: ds }) => (
                        <tr key={r.id}>
                          <td><strong>{r.name}</strong><br /><span className="muted">{r.children} Kinder, 1:{String(r.ratio).replace(".", ",")} · {r.from}–{r.to}{r.locationId && locName.get(r.locationId) ? ` · ${locName.get(r.locationId)}` : ""}</span></td>
                          {ds.map(({ d, c }) => (
                            <td key={d.day}>{c.closedBy ? <span className="muted" title={c.closedBy}>zu</span> : !c.applies ? <span className="muted">–</span> : c.ok ? <span className="badge">Besetzt</span> : <span className="badge warn">{c.gaps.length} {c.gaps.length === 1 ? "Lücke" : "Lücken"}</span>}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {problems.length > 0 && (
                  <section className="card" style={{ marginTop: "1rem" }}>
                    <h2>Lücken in dieser Woche</h2>
                    <ul className="list">
                      {problems.map(({ r, d, g }, i) => {
                        const free = freeSpringers(d.day, g, staff, info.springers, absentOn(d.day)).map((u) => info.names.get(u) ?? "");
                        return (
                          <li key={i}>
                            <strong>{d.label}</strong> · {r.name} · {g.from}–{g.to}: {g.have} von {g.need} Kräften
                            {g.qualNeed > 0 && <>, Fachkräfte {g.qualHave} von {g.qualNeed}</>}
                            <br /><span className="muted">{free.length > 0 ? `Springer frei: ${free.join(", ")}` : "Kein Springer frei."}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
              </>
            )}
            <section className="card" style={{ marginTop: "1rem" }}>
              <h2>Schließ- und Teamtage</h2>
              <p className="muted">An diesen Tagen gilt keine Mindestbesetzung. „zu“ in der Tabelle oben. Ein Tag für nur einen Standort betrifft nur Regeln dieses Standorts.</p>
              <ul className="list">
                {closures.map((x) => (
                  <li key={x.id} className="row between">
                    <span>{x.name} <span className="muted">{KIND_LABEL[x.kind]}, {fmtDay(x.from)}{x.to !== x.from && ` – ${fmtDay(x.to)}`}{x.locationId ? `, ${locations.find((l) => l.id === x.locationId)?.name ?? ""}` : ""}</span></span>
                    <ActionForm action={deleteClosureAction} submit="">
                      <input type="hidden" name="companyId" value={current.companyId} /><input type="hidden" name="id" value={x.id} />
                      <button className="small danger">Löschen</button>
                    </ActionForm>
                  </li>
                ))}
                {closures.length === 0 && <li className="muted">Noch keine eingetragen.</li>}
              </ul>
              <ActionForm action={createClosureAction} submit="Eintragen">
                <input type="hidden" name="companyId" value={current.companyId} />
                <label htmlFor="cl-name">Name (z. B. Sommerschließung, Teamtag Konzeption)</label>
                <input id="cl-name" name="name" required maxLength={80} />
                <label htmlFor="cl-kind">Art</label>
                <select id="cl-kind" name="kind" defaultValue="schliesstag"><option value="schliesstag">Schließtag</option><option value="teamtag">Teamtag</option></select>
                <div className="two">
                  <div><label htmlFor="cl-from">Von</label><input id="cl-from" name="from" type="date" required defaultValue={monday} /></div>
                  <div><label htmlFor="cl-to">Bis (leer = ein Tag)</label><input id="cl-to" name="to" type="date" /></div>
                </div>
                {locations.length > 0 && (
                  <>
                    <label htmlFor="cl-loc">Standort</label>
                    <select id="cl-loc" name="locationId" defaultValue=""><option value="">Alle Standorte</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  </>
                )}
                <p className="muted hint">Gearbeitet wird an Schließ- und Teamtagen normal (Soll bleibt). Planen Sie dafür Schichten, z. B. mit einer Vorlage „Teamtag“.</p>
              </ActionForm>
            </section>
            <div className="cards-two" style={{ marginTop: "1rem" }}>
              <section className="card">
                <h2>Regeln</h2>
                <ul className="list">
                  {rules.map((r) => (
                    <li key={r.id} className="row between">
                      <span>{r.name} <span className="muted">{r.children} Kinder, {requiredStaff(r.children, r.ratio)} Kräfte nötig{r.minQualified > 0 ? `, davon ${r.minQualified} Fachkraft` : ""}</span></span>
                      <ActionForm action={deleteRuleAction} submit="">
                        <input type="hidden" name="companyId" value={current.companyId} /><input type="hidden" name="id" value={r.id} />
                        <button className="small danger">Löschen</button>
                      </ActionForm>
                    </li>
                  ))}
                  {rules.length === 0 && <li className="muted">Noch keine Regel.</li>}
                </ul>
                <p className="muted hint">Wer Fachkraft oder Springer ist, stellen Sie unter Mitarbeiter ein. Abwesende (Urlaub, krank) zählen nicht mit.</p>
              </section>
              <section className="card">
                <h2>Regel anlegen</h2>
                <ActionForm action={createRuleAction} submit="Regel anlegen">
                  <input type="hidden" name="companyId" value={current.companyId} />
                  <label htmlFor="r-name">Name (z. B. Krippe Gruppe 1)</label>
                  <input id="r-name" name="name" required maxLength={80} />
                  {locations.length > 0 && (
                    <>
                      <label htmlFor="r-loc">Standort</label>
                      <select id="r-loc" name="locationId" defaultValue=""><option value="">Alle Standorte</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                    </>
                  )}
                  <div className="two">
                    <div><label htmlFor="r-children">Kinder (oder Bewohner)</label><input id="r-children" name="children" type="number" min={0} max={500} required defaultValue={10} /></div>
                    <div><label htmlFor="r-ratio">Je Kraft</label><input id="r-ratio" name="ratio" inputMode="decimal" required defaultValue="10" /></div>
                  </div>
                  <div className="two">
                    <div><label htmlFor="r-from">Von</label><input id="r-from" name="from" type="time" required defaultValue="07:00" /></div>
                    <div><label htmlFor="r-to">Bis</label><input id="r-to" name="to" type="time" required defaultValue="16:00" /></div>
                  </div>
                  <label htmlFor="r-minq">Davon mindestens Fachkräfte</label>
                  <input id="r-minq" name="minQualified" type="number" min={0} max={100} defaultValue={0} />
                  <fieldset style={{ border: 0, padding: 0, margin: ".75rem 0 0" }}>
                    <legend style={{ fontWeight: 600, padding: 0 }}>Wochentage</legend>
                    <div className="days-check">
                      {[1, 2, 3, 4, 5, 6, 0].map((w) => <label key={w}><input type="checkbox" name="wd" value={w} defaultChecked={w >= 1 && w <= 5} />{WEEKDAY_SHORT[w]}</label>)}
                    </div>
                  </fieldset>
                  <p className="muted hint">Die Regeln geben Sie nach dem Betreuungsschlüssel Ihres Bundeslands bzw. Ihrer Einrichtung an. Stundling schlägt keinen Schlüssel vor.</p>
                </ActionForm>
              </section>
            </div>
          </>
        );
      })()}

      {view === "orte" && (
        <div className="stack narrowcol">
          <section className="card">
              <h2>Standorte</h2>
              <ul className="list">
                {locations.map((l) => (
                  <li key={l.id} className="row between">
                    <span>{l.name}</span>
                    <ActionForm action={deleteLocationAction} submit="">
                      <input type="hidden" name="companyId" value={current.companyId} />
                      <input type="hidden" name="id" value={l.id} />
                      <button className="small danger">Löschen</button>
                    </ActionForm>
                  </li>
                ))}
                {locations.length === 0 && <li className="muted">Noch kein Standort. Ohne Standort gilt der Plan für die ganze Firma.</li>}
              </ul>
              <ActionForm action={createLocationAction} submit="Standort anlegen">
                <input type="hidden" name="companyId" value={current.companyId} />
                <label htmlFor="l-name">Name</label>
                <input id="l-name" name="name" required maxLength={80} />
              </ActionForm>
            </section>
        </div>
      )}

    </>
  );
}
