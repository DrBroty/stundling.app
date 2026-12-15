import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  codeStatus, createTerminal, deleteTerminal, listTerminals, newCode, newPairing, pairDevice, peekCode, redeemAndStamp, revokeTerminal, saveTerminalGeo, terminalByDevice,
} from "../src/lib/terminal";
import { getRunning, listEntries } from "../src/lib/worktime";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

async function setup() {
  const o = await makeCompany("A");
  const e = await addMember(o.userId, o.companyId, "employee");
  const token = await as(o.userId, (c) => createTerminal(c, o.userId, o.companyId, { name: "Eingang", locationId: null }));
  const dev = await pairDevice(app, token);
  return { o, e, token, device: dev!.deviceToken };
}

describe("Terminal: Anlegen und Koppeln", () => {
  it("nur Leitung legt an; Koppel-Link gilt einmal; Tablet erkennt sich", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    expect(await code(as(e.userId, (c) => createTerminal(c, e.userId, o.companyId, { name: "X", locationId: null })))).toBe("forbidden");
    const token = await as(o.userId, (c) => createTerminal(c, o.userId, o.companyId, { name: "Eingang", locationId: null }));
    expect(await code(as(o.userId, (c) => createTerminal(c, o.userId, o.companyId, { name: "Eingang", locationId: null })))).toBe("invalid"); // Name doppelt
    expect(await pairDevice(app, "falsch-falsch-falsch-falsch")).toBeNull();
    const dev = await pairDevice(app, token);
    expect(dev?.name).toBe("Eingang");
    expect(await pairDevice(app, token)).toBeNull(); // Einmal-Link
    expect((await terminalByDevice(app, dev!.deviceToken))?.companyName).toBe("A");
    expect(await terminalByDevice(app, "unbekannt")).toBeNull();
    // Hashes sind für niemanden lesbar
    await expect(as(o.userId, (c) => c.query("select device_hash from terminals"))).rejects.toThrow();
  });

  it("abgelaufener Koppel-Link, neu koppeln, sperren", async () => {
    const { o, token, device } = await setup();
    const [t] = await as(o.userId, (c) => listTerminals(c, o.companyId));
    const t2 = await as(o.userId, (c) => newPairing(c, o.userId, o.companyId, t.id));
    await admin.query("update terminals set pair_expires_at = now() - interval '1 minute'");
    expect(await pairDevice(app, t2)).toBeNull();
    const t3 = await as(o.userId, (c) => newPairing(c, o.userId, o.companyId, t.id));
    const dev2 = await pairDevice(app, t3);
    expect(dev2).not.toBeNull();
    expect(await terminalByDevice(app, device)).toBeNull(); // altes Gerät ersetzt
    expect(token).not.toBe(t3);
    await as(o.userId, (c) => revokeTerminal(c, o.userId, o.companyId, t.id));
    expect(await terminalByDevice(app, dev2!.deviceToken)).toBeNull();
    expect(await newCode(app, dev2!.deviceToken)).toBeNull();
  });

  it("Mandantentrennung", async () => {
    const { o, e } = await setup();
    const b = await makeCompany("B");
    expect(await as(e.userId, (c) => listTerminals(c, o.companyId))).toHaveLength(0);
    expect(await as(b.userId, (c) => listTerminals(c, o.companyId))).toHaveLength(0);
    const [t] = await as(o.userId, (c) => listTerminals(c, o.companyId));
    expect(await code(as(b.userId, (c) => deleteTerminal(c, b.userId, o.companyId, t.id)))).toBe("forbidden");
    expect(await code(as(b.userId, (c) => newPairing(c, b.userId, b.companyId, t.id)))).toBe("not_found"); // fremde Terminal-ID
  });
});

describe("Terminal: QR-Code und Stempeln", () => {
  it("Code gilt einmal: einstempeln, dann ausstempeln mit neuem Code; Serverzeit; Tablet sieht den Namen", async () => {
    const { o, e, device } = await setup();
    const c1 = (await newCode(app, device))!;
    expect((await codeStatus(app, device, c1.code)).state).toBe("open");
    expect(c1.expiresAt.getTime() - Date.now()).toBeGreaterThan(110_000);
    expect(c1.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(120_000);
    const peek = await as(e.userId, (c) => peekCode(c, e.userId, c1.code));
    expect(peek).toMatchObject({ state: "open", member: true, running: false, terminalName: "Eingang" });
    const now = new Date();
    const r = await as(e.userId, (c) => redeemAndStamp(c, e.userId, c1.code, now));
    expect(r.action).toBe("start");
    const run = await as(e.userId, (c) => getRunning(c, e.userId));
    expect(run?.startedAt.toISOString()).toBe(now.toISOString());
    expect((await admin.query("select device_hash is null as x, 1 from terminals limit 1")).rows).toHaveLength(1);
    const st = await codeStatus(app, device, c1.code);
    expect(st).toMatchObject({ state: "used", userName: expect.any(String), action: "start" });
    // zweites Mal mit demselben Code: abgelehnt, nichts doppelt
    expect(await code(as(e.userId, (c) => redeemAndStamp(c, e.userId, c1.code)))).toBe("used");
    // neuer Code: ausstempeln
    const c2 = (await newCode(app, device))!;
    const r2 = await as(e.userId, (c) => redeemAndStamp(c, e.userId, c2.code, new Date(now.getTime() + 8 * 3600_000)));
    expect(r2.action).toBe("stop");
    const list = await as(e.userId, (c) => listEntries(c, o.companyId, e.userId, new Date(now.getTime() - 1000), new Date(now.getTime() + 9 * 3600_000)));
    expect(list).toHaveLength(1);
    expect(list[0].endedAt).not.toBeNull();
    const dev = (await admin.query("select device_id, offline from work_entries")).rows[0];
    expect(dev.device_id).toMatch(/^terminal:/);
    expect(dev.offline).toBe(false);
  });

  it("nur ein Code gilt gleichzeitig, abgelaufene und fremde Codes werden abgelehnt", async () => {
    const { o, e, device } = await setup();
    const c1 = (await newCode(app, device))!;
    const c2 = (await newCode(app, device))!;
    expect(await code(as(e.userId, (c) => redeemAndStamp(c, e.userId, c1.code)))).toBe("not_found"); // ersetzt
    await admin.query("update terminal_codes set expires_at = now() - interval '1 second'");
    expect(await code(as(e.userId, (c) => redeemAndStamp(c, e.userId, c2.code)))).toBe("expired");
    expect((await codeStatus(app, device, c2.code)).state).toBe("expired");
    // Person aus anderer Firma
    const c3 = (await newCode(app, device))!;
    const b = await makeCompany("B");
    expect(await code(as(b.userId, (c) => redeemAndStamp(c, b.userId, c3.code)))).toBe("forbidden");
    expect((await codeStatus(app, device, c3.code)).state).toBe("open"); // nicht verbraucht
    // Code eines anderen Tablets ist hier nicht sichtbar
    const o2 = await makeCompany("C");
    const t2 = await as(o2.userId, (c) => createTerminal(c, o2.userId, o2.companyId, { name: "Büro", locationId: null }));
    const d2 = (await pairDevice(app, t2))!.deviceToken;
    expect((await codeStatus(app, d2, c3.code)).state).toBe("expired");
    expect(await as(o.userId, (c) => peekCode(c, o.userId, "x".repeat(10)))).toBeNull();
  });

  it("Fehler beim Stempeln nimmt den Code nicht weg (Transaktion)", async () => {
    const { o, e, device } = await setup();
    // Person läuft in einer anderen Firma
    const other = await makeCompany("Andere", "e-multi@x.test");
    await admin.query("insert into memberships(company_id, user_id, role) values ($1,$2,'employee')", [other.companyId, e.userId]);
    await admin.query("insert into work_entries(id, company_id, user_id, started_at, source) values (gen_random_uuid(), $1, $2, now() - interval '1 hour', 'timer')", [other.companyId, e.userId]);
    const c1 = (await newCode(app, device))!;
    expect(await code(as(e.userId, (c) => redeemAndStamp(c, e.userId, c1.code)))).toBe("invalid");
    expect((await codeStatus(app, device, c1.code)).state).toBe("open");
    expect(o.companyId).toBeTruthy();
  });
});

describe("Terminal: Standortprüfung", () => {
  const HERE = { lat: 52.52, lng: 13.405 };
  const near = { lat: 52.5205, lng: 13.405, accuracy: 10 }; // ca. 55 m
  const far = { lat: 52.53, lng: 13.405, accuracy: 10 }; // ca. 1,1 km

  async function geo(mode: "off" | "hinweis" | "pflicht", radius = 150) {
    const s = await setup();
    const [t] = await as(s.o.userId, (c) => listTerminals(c, s.o.companyId));
    await as(s.o.userId, (c) => saveTerminalGeo(c, s.o.userId, s.o.companyId, t.id, { mode, ...HERE, radius }));
    return s;
  }
  const fresh = async (device: string) => (await newCode(app, device))!.code;

  it("Pflicht: nur am Terminal, Code bleibt bei Fehlschlag gültig", async () => {
    const s = await geo("pflicht");
    const c = await fresh(s.device);
    expect(await code(as(s.e.userId, (x) => redeemAndStamp(x, s.e.userId, c, new Date(), far)))).toBe("outside");
    expect(await code(as(s.e.userId, (x) => redeemAndStamp(x, s.e.userId, c, new Date(), null)))).toBe("no_position");
    expect(await getRunning(app, s.e.userId)).toBeNull();
    const ok = await as(s.e.userId, (x) => redeemAndStamp(x, s.e.userId, c, new Date(), near));
    expect(ok).toMatchObject({ action: "start", geo: "inside" });
  });

  it("Hinweis: stempelt trotzdem, markiert den Eintrag", async () => {
    const s = await geo("hinweis");
    const r = await as(s.e.userId, async (x) => redeemAndStamp(x, s.e.userId, await fresh(s.device), new Date(), far));
    expect(r.geo).toBe("outside");
    const run = (await getRunning(app, s.e.userId)) ?? (await as(s.e.userId, (x) => getRunning(x, s.e.userId)));
    expect(run?.note).toContain("außerhalb des Standorts");
    const r2 = await as(s.e.userId, async (x) => redeemAndStamp(x, s.e.userId, await fresh(s.device), new Date(), null));
    expect(r2).toMatchObject({ action: "stop", geo: "unknown" });
    const list = await as(s.e.userId, (x) => listEntries(x, s.o.companyId, s.e.userId, new Date(0), new Date(Date.now() + 86400000)));
    expect(list[0].note).toContain("außerhalb des Standorts");
    expect(list[0].note).toContain("nicht geprüft");
  });

  it("Aus: Position wird ignoriert; Peek zeigt den Modus", async () => {
    const s = await setup();
    const c = await fresh(s.device);
    expect((await as(s.e.userId, (x) => peekCode(x, s.e.userId, c)))?.geoMode).toBe("off");
    const r = await as(s.e.userId, (x) => redeemAndStamp(x, s.e.userId, c, new Date(), far));
    expect(r.geo).toBe("off");
  });

  it("Einstellen: nur Leitung, Position nötig, Koordinaten nicht für Mitarbeiter lesbar", async () => {
    const s = await setup();
    const [t] = await as(s.o.userId, (c) => listTerminals(c, s.o.companyId));
    expect(await code(as(s.e.userId, (c) => saveTerminalGeo(c, s.e.userId, s.o.companyId, t.id, { mode: "pflicht", ...HERE, radius: 100 })))).toBe("forbidden");
    expect(await code(as(s.o.userId, (c) => saveTerminalGeo(c, s.o.userId, s.o.companyId, t.id, { mode: "pflicht", lat: null, lng: null, radius: 100 })))).toBe("invalid");
    expect(await code(as(s.o.userId, (c) => saveTerminalGeo(c, s.o.userId, s.o.companyId, t.id, { mode: "pflicht", ...HERE, radius: 5 })))).toBe("invalid");
    await as(s.o.userId, (c) => saveTerminalGeo(c, s.o.userId, s.o.companyId, t.id, { mode: "hinweis", ...HERE, radius: 100 }));
    // Radius ändern ohne neue Position behält den Standort
    await as(s.o.userId, (c) => saveTerminalGeo(c, s.o.userId, s.o.companyId, t.id, { mode: "pflicht", lat: null, lng: null, radius: 300 }));
    expect((await as(s.o.userId, (c) => listTerminals(c, s.o.companyId)))[0]).toMatchObject({ geoMode: "pflicht", geoSet: true, geoRadius: 300 });
    expect((await as(s.e.userId, (c) => c.query("select geo_lat from terminals"))).rowCount).toBe(0);
  });
});
