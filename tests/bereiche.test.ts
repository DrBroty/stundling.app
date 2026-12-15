import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { createArea, deleteArea, listAreas, setAreaTone } from "../src/lib/areas";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));

describe("Bereiche", () => {
  it("Leitung legt an, ändert Farbe und löscht; Mitarbeiter lesen nur", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    await asUser(app, m.userId, (c) => createArea(c, m.userId, o.companyId, { name: "Küche", tone: 2 }));
    expect(await code(asUser(app, e.userId, (c) => createArea(c, e.userId, o.companyId, { name: "Bar", tone: 1 })))).toBe("forbidden");
    const [a] = await asUser(app, e.userId, (c) => listAreas(c, o.companyId));
    expect(a).toMatchObject({ name: "Küche", tone: 2 });
    await asUser(app, m.userId, (c) => setAreaTone(c, m.userId, o.companyId, a.id, 3));
    expect((await asUser(app, o.userId, (c) => listAreas(c, o.companyId)))[0].tone).toBe(3);
    expect(await code(asUser(app, e.userId, (c) => setAreaTone(c, e.userId, o.companyId, a.id, 1)))).toBe("forbidden");
    await asUser(app, m.userId, (c) => deleteArea(c, m.userId, o.companyId, a.id));
    expect(await asUser(app, o.userId, (c) => listAreas(c, o.companyId))).toHaveLength(0);
  });

  it("Eingaben werden geprüft, doppelter Name wird abgelehnt", async () => {
    const o = await makeCompany("A");
    const mk = (x: object) => code(asUser(app, o.userId, (c) => createArea(c, o.userId, o.companyId, { name: "Service", tone: 1, ...x })));
    expect(await mk({})).toBe("ok");
    expect(await mk({})).toBe("invalid");
    expect(await mk({ name: " " })).toBe("invalid");
    expect(await mk({ name: "x".repeat(41) })).toBe("invalid");
    expect(await mk({ name: "Bar", tone: 9 })).toBe("invalid");
  });

  it("Mandantentrennung: fremde Firma sieht und ändert nichts", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    await asUser(app, a.userId, (c) => createArea(c, a.userId, a.companyId, { name: "Service", tone: 1 }));
    expect(await asUser(app, b.userId, async (c) => (await c.query("select id from areas")).rowCount)).toBe(0);
    expect(await code(asUser(app, b.userId, (c) => createArea(c, b.userId, a.companyId, { name: "Bar", tone: 1 })))).toBe("forbidden");
    await asUser(app, b.userId, (c) => c.query("delete from areas"));
    expect(await asUser(app, a.userId, (c) => listAreas(c, a.companyId))).toHaveLength(1);
  });
});
