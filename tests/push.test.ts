import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { notify, sendReminders, type Sender } from "../src/lib/push";
import { createShift, setPublished } from "../src/lib/plan";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const reg = (u: string, ep: string) => as(u, (c) => c.query("select push_register($1,'pk-0123456789','au-0123456789','Test')", [ep]));
const outbox = () => {
  const sent: { endpoint: string; body: { title: string } }[] = [];
  const send: Sender = async (t, payload) => { sent.push({ endpoint: t.endpoint, body: JSON.parse(payload) }); };
  return { sent, send };
};
const msg = { title: "T", body: "B", url: "/app" };

describe("Push: Geräte und Empfänger", () => {
  it("ein Gerät gehört einer Person, Wechsel übernimmt es", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await reg(o.userId, "https://push.test/1");
    await reg(e.userId, "https://push.test/1");
    expect((await admin.query("select user_id from push_subscriptions")).rows).toEqual([{ user_id: e.userId }]);
    expect((await as(o.userId, (c) => c.query("select * from push_subscriptions"))).rows).toHaveLength(0); // fremde Geräte unsichtbar
  });

  it("nur Mitglieder der Firma, Einstellungen werden beachtet", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const fremd = await makeCompany("B");
    await reg(e.userId, "https://push.test/e");
    await reg(fremd.userId, "https://push.test/f");
    const { sent, send } = outbox();
    expect(await as(o.userId, (c) => notify(c, o.companyId, [e.userId, fremd.userId], "plan", msg, send))).toBe(1);
    expect(sent.map((s) => s.endpoint)).toEqual(["https://push.test/e"]);
    await as(e.userId, (c) => c.query("insert into push_prefs(user_id, plan) values ($1, false)", [e.userId]));
    expect(await as(o.userId, (c) => notify(c, o.companyId, [e.userId], "plan", msg, send))).toBe(0);
    expect(await as(o.userId, (c) => notify(c, o.companyId, [e.userId], "absence", msg, send))).toBe(1); // andere Art bleibt an
    // Wer nicht Mitglied ist, bekommt über push_targets nichts heraus
    const r = await as(fremd.userId, (c) => c.query("select * from push_targets($1,$2,'plan')", [o.companyId, [e.userId]]));
    expect(r.rows).toHaveLength(0);
  });

  it("tote Geräte werden entfernt", async () => {
    const o = await makeCompany("A");
    await reg(o.userId, "https://push.test/tot");
    const send: Sender = async () => { throw Object.assign(new Error("gone"), { statusCode: 410 }); };
    expect(await as(o.userId, (c) => notify(c, o.companyId, [o.userId], "plan", msg, send))).toBe(0);
    expect((await admin.query("select * from push_subscriptions")).rows).toHaveLength(0);
  });
});

describe("Push: Erinnerung Stempeln vergessen", () => {
  async function shiftAgo(o: { userId: string; companyId: string }, userId: string, minutesAgo: number) {
    const s = new Date(Date.now() - minutesAgo * 60_000), e = new Date(s.getTime() + 8 * 3600_000);
    await admin.query("insert into shifts(company_id, user_id, starts_at, ends_at, break_minutes, published, created_by) values ($1,$2,$3,$4,0,true,$5)", [o.companyId, userId, s, e, o.userId]);
    return s;
  }

  it("einmal, nicht bei Stempelzeit, Abwesenheit oder zu früh", async () => {
    const o = await makeCompany("A");
    const a = await addMember(o.userId, o.companyId, "employee");
    const b = await addMember(o.userId, o.companyId, "employee");
    const c2 = await addMember(o.userId, o.companyId, "employee");
    for (const u of [a, b, c2]) await reg(u.userId, `https://push.test/${u.userId}`);
    await shiftAgo(o, a.userId, 20);
    const sb = await shiftAgo(o, b.userId, 20);
    await admin.query("insert into work_entries(id, company_id, user_id, started_at, source) values (gen_random_uuid(), $1, $2, $3, 'timer')", [o.companyId, b.userId, new Date(sb.getTime() + 60_000)]);
    await shiftAgo(o, c2.userId, 3); // noch zu früh
    const { sent, send } = outbox();
    expect(await sendReminders(app, send)).toBe(1);
    expect(sent[0].endpoint).toBe(`https://push.test/${a.userId}`);
    expect(await sendReminders(app, send)).toBe(0); // nicht doppelt
  });

  it("keine Erinnerung bei genehmigtem Urlaub oder abgeschalteter Art", async () => {
    const o = await makeCompany("A");
    const a = await addMember(o.userId, o.companyId, "employee");
    const b = await addMember(o.userId, o.companyId, "employee");
    for (const u of [a, b]) await reg(u.userId, `https://push.test/${u.userId}`);
    const s = await shiftAgo(o, a.userId, 20);
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(s);
    await admin.query("insert into absences(company_id, user_id, type, from_day, to_day, status, created_by) values ($1,$2,'urlaub',$3,$3,'genehmigt',$2)", [o.companyId, a.userId, day]);
    await shiftAgo(o, b.userId, 20);
    await admin.query("insert into push_prefs(user_id, reminder) values ($1, false)", [b.userId]);
    const { sent, send } = outbox();
    expect(await sendReminders(app, send)).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe("Veröffentlichen liefert betroffene Personen", () => {
  it("setPublished sammelt Personen", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => createShift(c, o.userId, o.companyId, { day: "2027-03-02", start: "08:00", end: "16:00", breakMinutes: 30, userId: e.userId, locationId: null, title: "", note: "" }));
    const users = new Set<string>();
    expect(await as(o.userId, (c) => setPublished(c, o.companyId, "2027-03-01", 7, true, null, users))).toBe(1);
    expect([...users]).toEqual([e.userId]);
  });
});
