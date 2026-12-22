import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { addMember, admin, app, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { AppError, acceptInvitationAsUser, createInvitation, listFormerMembers, removeMember } from "../src/lib/service";
import { applyStampEvent, correctEntry, getRunning, listAudit, listCompanyAudit, loadMonth, verifyAudit } from "../src/lib/worktime";
import { approveMonth } from "../src/lib/approval";
import { signMonth } from "../src/lib/signature";
import { copyWeek, createLocation, createShift, deleteLocation, listLocations, listShifts, setPublished } from "../src/lib/plan";
import { createAbsence } from "../src/lib/absence";
import { resetPin } from "../src/lib/pin";
import { offerSwap, takeSwap } from "../src/lib/swap";
import { deleteAccount } from "../src/lib/account";
import { encryptExisting } from "../src/lib/pii";
import { deleteCompany } from "../src/lib/company";
import { sendReminders } from "../src/lib/push";
import { overview } from "../src/lib/calc";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
type Who = { userId: string; companyId: string };

async function setup() {
  const o = await makeCompany("A");
  const mgr = await addMember(o.userId, o.companyId, "manager");
  const e = await addMember(o.userId, o.companyId, "employee");
  const k = await addMember(o.userId, o.companyId, "employee");
  const fremd = await makeCompany("B");
  return { o, mgr, e, k, fremd };
}
const start = (w: Who, at = new Date()) => {
  const id = randomUUID();
  return as(w.userId, (c) => applyStampEvent(c, w.userId, { type: "start", entryId: id, companyId: w.companyId, at: at.toISOString(), offline: false }, at)).then(() => id);
};
const shift = (o: Who, userId: string | null, day: string, begin = "08:00", end = "12:00", locationId: string | null = null) =>
  as(o.userId, (c) => createShift(c, o.userId, o.companyId, { day, start: begin, end, breakMinutes: 0, userId, locationId, title: "Früh", note: "" }));
const oldEntry = (w: Who) => admin.query(
  "insert into work_entries(id,company_id,user_id,started_at,ended_at,source) values ($3,$1,$2,'2026-11-05 07:00+00','2026-11-05 15:00+00','timer') returning id",
  [w.companyId, w.userId, randomUUID()]).then((r) => r.rows[0].id as string);
const DAY = "2030-03-04"; // Montag, weit in der Zukunft
const NOW = new Date("2026-12-20T12:00:00Z");

describe("Ausscheiden: Aufräumen", () => {
  it("laufende Uhr endet mit Protokoll, neue Firma kann sofort stempeln", async () => {
    const { o, e, fremd } = await setup();
    const id = await start(e, new Date(Date.now() - 3600_000));
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    expect(await as(e.userId, (c) => getRunning(c, e.userId))).toBeNull();
    const row = (await admin.query("select extract(epoch from ended_at - started_at)::int as s, time_flag from work_entries where id=$1", [id])).rows[0];
    expect(row.s).toBeGreaterThanOrEqual(3600);
    expect(row.s).toBeLessThan(3700);
    expect(row.time_flag).toBeNull();
    const audit = await as(o.userId, (c) => listAudit(c, id));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "korrektur", before: { endedAt: null } });
    expect(new Date(String(audit[0].after!.endedAt)).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(await as(o.userId, (c) => verifyAudit(c, o.companyId))).toEqual({ total: 1, broken: 0 });
    // Einladung in eine andere Firma annehmen und dort stempeln
    const { token } = await as(fremd.userId, (c) => createInvitation(c, fremd.userId, fremd.companyId, { email: e.email, role: "employee" }));
    await as(e.userId, (c) => acceptInvitationAsUser(c, token, e.userId));
    await start({ userId: e.userId, companyId: fremd.companyId });
    expect((await as(e.userId, (c) => getRunning(c, e.userId)))!.companyId).toBe(fremd.companyId);
  });

  it("vergessene Uhr (über 12 Stunden) wird als unsicher markiert, die Leitung kann sie berichtigen", async () => {
    const { o, e } = await setup();
    const at = new Date("2026-12-18T07:00:00Z");
    const id = await start(e, at);
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    expect((await admin.query("select time_flag from work_entries where id=$1", [id])).rows[0].time_flag).toBe("unsicher");
    await as(o.userId, (c) => correctEntry(c, o.userId, id, { day: "2026-12-18", start: "08:00", end: "16:00", breakMinutes: 30, note: "", reason: "Feierabend war 16 Uhr" }));
    expect((await admin.query("select extract(epoch from ended_at - started_at)::int as s from work_entries where id=$1", [id])).rows[0].s).toBe(8 * 3600);
    // Die ausgeschiedene Person selbst darf nichts mehr ändern
    expect(await code(as(e.userId, (c) => correctEntry(c, e.userId, id, { day: "2026-12-18", start: "08:00", end: "20:00", breakMinutes: 0, note: "", reason: "mehr" })))).not.toBe("ok");
  });

  it("künftige Schichten werden offen, vergangene bleiben, Anträge und PIN verschwinden", async () => {
    const { o, e, k } = await setup();
    await shift(o, e.userId, DAY);
    await shift(o, k.userId, DAY);
    await admin.query("insert into shifts(company_id,user_id,starts_at,ends_at,published) values ($1,$2,'2026-11-05 07:00+00','2026-11-05 15:00+00',true)", [o.companyId, e.userId]);
    await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "urlaub", from: "2030-04-01", to: "2030-04-05", note: "" }));
    await as(e.userId, (c) => resetPin(c, e.userId, o.companyId, e.userId));
    await as(e.userId, (c) => removeMember(c, e.userId, o.companyId, e.userId)); // tritt selbst aus
    const s = (await admin.query("select user_id, starts_at > now() as future from shifts where company_id=$1 order by starts_at, user_id nulls first", [o.companyId])).rows;
    expect(s).toEqual([{ user_id: e.userId, future: false }, { user_id: null, future: true }, { user_id: k.userId, future: true }]);
    expect((await admin.query("select status from absences")).rows).toEqual([{ status: "storniert" }]);
    expect((await admin.query("select 1 from member_pins")).rowCount).toBe(0);
  });

  it("laufende Tausche: eigenes Angebot endet, übernommenes ist wieder offen", async () => {
    const { o, e, k } = await setup();
    await shift(o, e.userId, DAY);
    await shift(o, k.userId, DAY);
    await as(o.userId, (c) => setPublished(c, o.companyId, DAY, 1, true));
    const of = async (u: string) => (await admin.query("select id from shifts where user_id=$1", [u])).rows[0].id as string;
    const mine = await as(e.userId, async (c) => offerSwap(c, await of(e.userId), null, ""));
    const theirs = await as(k.userId, async (c) => offerSwap(c, await of(k.userId), null, ""));
    await as(e.userId, (c) => takeSwap(c, theirs));
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    const st = async (id: string) => (await admin.query("select status, to_user from shift_swaps where id=$1", [id])).rows[0];
    expect(await st(mine)).toEqual({ status: "zurueckgezogen", to_user: null });
    expect(await st(theirs)).toEqual({ status: "offen", to_user: null });
  });

  it("Firma löschen und Konto löschen funktionieren weiter", async () => {
    const { o, e, fremd } = await setup();
    await start(e);
    await start(fremd);
    await shift(o, e.userId, DAY);
    await as(e.userId, (c) => c.query("select push_register('https://push.test/e','pk-0123456789','au-0123456789','Test')"));
    await as(e.userId, (c) => c.query("insert into push_prefs(user_id) values ($1)", [e.userId]));
    await as(e.userId, (c) => deleteAccount(c, e.userId, PW));
    for (const t of ["memberships", "push_subscriptions", "push_prefs", "stamp_sync", "stamp_sync_devices", "sessions"])
      expect([t, (await admin.query(`select 1 from ${t} where user_id=$1`, [e.userId])).rowCount]).toEqual([t, 0]);
    expect((await admin.query("select 1 from work_entries where user_id=$1 and ended_at is null", [e.userId])).rowCount).toBe(0);
    expect((await admin.query("select 1 from shifts where user_id=$1", [e.userId])).rowCount).toBe(0);
    expect((await as(o.userId, (c) => listFormerMembers(c, o.companyId))).map((x) => x.name)).toEqual(["Gelöschte Person"]);
    await as(fremd.userId, (c) => deleteCompany(c, fremd.userId, fremd.companyId, PW, "B"));
    expect((await admin.query("select 1 from companies where id=$1", [fremd.companyId])).rowCount).toBe(0);
  });
});

describe("Ausscheiden: Zeiten bleiben abrufbar", () => {
  it("Leitung lädt, gibt frei und unterschreibt den Monat, das Soll endet am letzten Tag", async () => {
    const { o, mgr, e } = await setup();
    await oldEntry(e);
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    await admin.query("update former_members set joined_at='2026-11-02 08:00+00', left_at='2026-11-06 16:00+00'");
    const d = (await as(mgr.userId, (c) => loadMonth(c, o.companyId, e.userId, "2026-11", NOW)))!;
    expect(d.entries).toHaveLength(1);
    expect(d.overview.sollMin).toBe(5 * 480); // 2. bis 6. November
    expect(d.overview.balanceMin).toBe(480 - 5 * 480);
    expect((await as(mgr.userId, (c) => loadMonth(c, o.companyId, e.userId, "2026-12", NOW)))!.overview.balanceMin).toBe(480 - 5 * 480); // wächst nicht weiter
    await as(mgr.userId, (c) => approveMonth(c, mgr.userId, o.companyId, e.userId, "2026-11", NOW));
    await as(mgr.userId, (c) => signMonth(c, mgr.userId, o.companyId, e.userId, "2026-11", "lead", "[[[1,1],[2,2]]]", NOW));
    const again = (await as(o.userId, (c) => loadMonth(c, o.companyId, e.userId, "2026-11", NOW)))!;
    expect(again.approval).not.toBeNull();
    expect(again.signatures.map((s) => s.role)).toEqual(["lead"]);
  });

  it("Liste der Ausgeschiedenen: Zeitraum, Rückkehr, Name im Protokoll", async () => {
    const { o, e } = await setup();
    const id = await start(e);
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    const f = await as(o.userId, (c) => listFormerMembers(c, o.companyId));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ userId: e.userId, role: "employee", email: "" });
    expect(await as(o.userId, (c) => listFormerMembers(c, o.companyId, "2099-01-01"))).toHaveLength(0);
    const month = new Date().toISOString().slice(0, 7);
    expect((await as(o.userId, (c) => listCompanyAudit(c, o.companyId, month))).find((a) => a.entryId === id)!.userName).toBe(f[0].name);
    const { token } = await as(o.userId, (c) => createInvitation(c, o.userId, o.companyId, { email: e.email, role: "employee" }));
    await as(e.userId, (c) => acceptInvitationAsUser(c, token, e.userId));
    expect(await as(o.userId, (c) => listFormerMembers(c, o.companyId))).toHaveLength(0);
  });

  it("Mandantentrennung: Mitarbeiter und fremde Firmen sehen Ausgeschiedene und ihre Zeiten nicht", async () => {
    const { o, e, k, fremd } = await setup();
    const id = await oldEntry(e);
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    for (const u of [k.userId, fremd.userId]) {
      expect(await as(u, (c) => listFormerMembers(c, o.companyId))).toHaveLength(0);
      expect((await as(u, (c) => c.query("select 1 from former_members"))).rowCount).toBe(0);
      expect(await as(u, (c) => loadMonth(c, o.companyId, e.userId, "2026-11", NOW))).toBeNull();
      expect((await as(u, (c) => c.query("update work_entries set note='x' where id=$1", [id]))).rowCount).toBe(0);
      expect(await code(as(u, (c) => approveMonth(c, u, o.companyId, e.userId, "2026-11", NOW)))).toBe("forbidden");
    }
    // Leitung einer fremden Firma, in der die Person jetzt arbeitet, sieht weiter nur die eigene Firma
    const { token } = await as(fremd.userId, (c) => createInvitation(c, fremd.userId, fremd.companyId, { email: e.email, role: "employee" }));
    await as(e.userId, (c) => acceptInvitationAsUser(c, token, e.userId));
    expect((await as(fremd.userId, (c) => c.query("select 1 from work_entries"))).rowCount).toBe(0);
    // Die App-Rolle darf weder die Liste ändern noch das Aufräumen selbst auslösen
    expect(await code(as(o.userId, (c) => c.query("delete from former_members")))).toBe("ERR:42501");
    expect(await code(as(o.userId, (c) => c.query("select member_cleanup($1,$2)", [o.companyId, k.userId])))).toBe("ERR:42501");
    // Personendaten (E-Mail, Adresse) bleiben für die alte Firma unsichtbar
    expect((await as(o.userId, (c) => c.query("select 1 from users where id=$1", [e.userId]))).rowCount).toBe(0);
  });
});

describe("Alte Zeilen Ausgeschiedener blockieren nichts", () => {
  it("Woche veröffentlichen, Standort löschen, Woche kopieren", async () => {
    const { o, e, k } = await setup();
    await as(o.userId, (c) => createLocation(c, o.companyId, "Haus 1"));
    const [loc] = await as(o.userId, (c) => listLocations(c, o.companyId));
    await shift(o, e.userId, "2026-11-02", "08:00", "12:00", loc.id);
    await shift(o, k.userId, "2026-11-02", "08:00", "12:00", loc.id);
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    expect(await as(o.userId, (c) => setPublished(c, o.companyId, "2026-11-02", 7, true))).toBe(2);
    expect(await as(o.userId, (c) => copyWeek(c, o.userId, o.companyId, "2026-11-02", DAY, 1))).toEqual({ created: 2, open: 1 });
    expect((await as(o.userId, (c) => listShifts(c, o.companyId, DAY, 7))).map((s) => s.userId).sort()).toEqual([k.userId, null].sort());
    await as(o.userId, (c) => deleteLocation(c, o.companyId, loc.id));
    // Neu zuteilen an Ausgeschiedene bleibt verboten
    expect(await code(shift(o, e.userId, "2030-03-05"))).toBe("invalid");
  });

  it("Nachverschlüsseln klappt auch bei Krankmeldungen Ausgeschiedener", async () => {
    const { o, e } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "krank", from: "2026-11-02", to: "2026-11-03", note: "alt" }));
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    await admin.query("update absences set med_enc=null, note='alt' where id=$1", [id]);
    expect(await encryptExisting(admin)).toMatchObject({ absences: 1 });
    expect((await admin.query("select note, med_enc is not null as enc from absences where id=$1", [id])).rows[0]).toEqual({ note: "", enc: true });
  });

  it("Stempel-Erinnerung geht nicht an Ausgeschiedene", async () => {
    const { o, e, k } = await setup();
    for (const [i, u] of [e, k].entries()) {
      await as(u.userId, (c) => c.query("select push_register($1,'pk-0123456789','au-0123456789','Test')", [`https://push.test/${i}`]));
      await admin.query("insert into shifts(company_id,user_id,starts_at,ends_at,published) values ($1,$2, now() - interval '20 minutes', now() + interval '4 hours', true)", [o.companyId, u.userId]);
    }
    await as(o.userId, (c) => removeMember(c, o.userId, o.companyId, e.userId));
    const sent: string[] = [];
    await sendReminders(app, async (t) => { sent.push(t.endpoint); });
    expect(sent).toEqual(["https://push.test/1"]);
  });
});

describe("Überschneidungen gelten je Firma", () => {
  it("Schicht und Abwesenheit in Firma A verraten Firma B nichts und blockieren sie nicht", async () => {
    const { o, e, fremd } = await setup();
    const { token } = await as(fremd.userId, (c) => createInvitation(c, fremd.userId, fremd.companyId, { email: e.email, role: "employee" }));
    await as(e.userId, (c) => acceptInvitationAsUser(c, token, e.userId));
    await shift(o, e.userId, DAY);
    expect(await code(shift(fremd, e.userId, DAY))).toBe("ok");
    expect(await code(shift(fremd, e.userId, DAY))).toBe("overlap"); // in derselben Firma weiter gesperrt
    const ab = (w: Who) => as(w.userId, (c) => createAbsence(c, w.userId, w.companyId, { type: "krank", from: "2030-04-01", to: "2030-04-05", note: "", userId: e.userId }));
    expect(await code(ab(o))).toBe("ok");
    expect(await code(ab(fremd))).toBe("ok");
    expect(await code(ab(fremd))).toBe("overlap");
  });
});

it("Soll endet mit dem letzten Tag, Zeiten danach zählen noch", () => {
  const o = overview({
    month: { first: "2026-11-01", last: "2026-11-30" }, entries: [], now: NOW,
    settings: { weeklyMinutes: 2400, balanceStartMinutes: 0, startDay: "2026-11-02", endDay: "2026-11-03" },
  });
  expect(o.sollMin).toBe(960);
  expect(o.balanceMin).toBe(-960);
});
