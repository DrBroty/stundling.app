import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { createCalendarEntry, deleteCalendarEntry, listCalendar } from "../src/lib/calendar";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const entry = { day: "2026-12-19", time: "11:30", title: "Schlachtschlüssel", category: "reservierung" as const, note: "" };

describe("Kalender", () => {
  it("Leitung trägt ein, alle Mitglieder lesen, Mitarbeiter schreiben nicht", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    await asUser(app, m.userId, (c) => createCalendarEntry(c, m.userId, o.companyId, entry));
    expect(await code(asUser(app, e.userId, (c) => createCalendarEntry(c, e.userId, o.companyId, entry)))).toBe("forbidden");
    const list = await asUser(app, e.userId, (c) => listCalendar(c, o.companyId, "2026-12-01", "2026-12-31"));
    expect(list).toMatchObject([{ day: "2026-12-19", time: "11:30", title: "Schlachtschlüssel", category: "reservierung" }]);
  });

  it("Eingaben werden geprüft, Uhrzeit ist optional", async () => {
    const o = await makeCompany("A");
    const bad = (x: object) => code(asUser(app, o.userId, (c) => createCalendarEntry(c, o.userId, o.companyId, { ...entry, ...x } as typeof entry)));
    expect(await bad({ title: "  " })).toBe("invalid");
    expect(await bad({ title: "x".repeat(81) })).toBe("invalid");
    expect(await bad({ category: "boese" })).toBe("invalid");
    expect(await bad({ day: "morgen" })).toBe("invalid");
    expect(await bad({ time: "25-99" })).toBe("invalid");
    expect(await bad({ time: "" })).toBe("ok");
    const list = await asUser(app, o.userId, (c) => listCalendar(c, o.companyId, "2026-12-01", "2026-12-31"));
    expect(list[0].time).toBeNull();
  });

  it("Mandantentrennung: fremde Firma sieht, ändert und löscht nichts", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    await asUser(app, a.userId, (c) => createCalendarEntry(c, a.userId, a.companyId, entry));
    expect(await asUser(app, b.userId, async (c) => (await c.query("select id from calendar_entries")).rowCount)).toBe(0);
    expect(await code(asUser(app, b.userId, (c) => createCalendarEntry(c, b.userId, a.companyId, entry)))).toBe("forbidden");
    const id = (await asUser(app, a.userId, (c) => listCalendar(c, a.companyId, "2026-12-01", "2026-12-31")))[0].id;
    await asUser(app, b.userId, async (c) => { await c.query("delete from calendar_entries where id=$1", [id]); await c.query("update calendar_entries set title='x' where id=$1", [id]); });
    expect((await asUser(app, a.userId, (c) => listCalendar(c, a.companyId, "2026-12-01", "2026-12-31")))[0].title).toBe("Schlachtschlüssel");
    await asUser(app, a.userId, (c) => deleteCalendarEntry(c, a.userId, a.companyId, id));
    expect(await asUser(app, a.userId, (c) => listCalendar(c, a.companyId, "2026-12-01", "2026-12-31"))).toHaveLength(0);
  });
});
