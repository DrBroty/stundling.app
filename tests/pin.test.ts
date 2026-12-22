import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, admin, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { clearPin, listPins, pinHash, resetPin, setTerminalPinEnabled, stampByPin } from "../src/lib/pin";
import { createTerminal, listTerminals, pairDevice } from "../src/lib/terminal";
import { getRunning, listEntries } from "../src/lib/worktime";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

async function setup(pinOn = true) {
  const o = await makeCompany("A");
  const e = await addMember(o.userId, o.companyId, "employee");
  const token = await as(o.userId, (c) => createTerminal(c, o.userId, o.companyId, { name: "Eingang", locationId: null }));
  const device = (await pairDevice(app, token))!.deviceToken;
  const [t] = await as(o.userId, (c) => listTerminals(c, o.companyId));
  if (pinOn) await as(o.userId, (c) => setTerminalPinEnabled(c, o.userId, o.companyId, t.id, true));
  const pin = await as(e.userId, (c) => resetPin(c, e.userId, o.companyId, e.userId));
  return { o, e, device, t, pin };
}

describe("PIN-Stempeln", () => {
  it("richtige PIN stempelt ein und aus, mit Serverzeit", async () => {
    const s = await setup();
    expect(s.pin).toMatch(/^[0-9]{6}$/);
    const a = await stampByPin(app, s.device, s.pin);
    expect(a).toMatchObject({ action: "start" });
    expect(await as(s.e.userId, (c) => getRunning(c, s.e.userId))).not.toBeNull();
    // Sofort noch einmal (doppelt getippt): bleibt eingestempelt
    expect((await Promise.all([1, 2].map(() => stampByPin(app, s.device, s.pin)))).map((x) => x.action)).toEqual(["start", "start"]);
    const b = await stampByPin(app, s.device, s.pin, new Date(Date.now() + 60_000));
    expect(b.action).toBe("stop");
    const list = await as(s.e.userId, (c) => listEntries(c, s.o.companyId, s.e.userId, new Date(0), new Date(Date.now() + 86400000)));
    expect(list).toHaveLength(1);
    expect(list[0].endedAt).not.toBeNull();
  });

  it("falsche PIN, Sperre nach 5 Fehlern, auch für die richtige PIN", async () => {
    const s = await setup();
    const wrong = s.pin === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect(await code(stampByPin(app, s.device, wrong))).toBe("wrong");
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("locked");
    expect(await as(s.e.userId, (c) => getRunning(c, s.e.userId))).toBeNull();
    await admin.query("update terminals set pin_locked_until = now() - interval '1 minute'");
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("ok");
  });

  it("Erfolg setzt den Fehlerzähler zurück", async () => {
    const s = await setup();
    const wrong = s.pin === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await code(stampByPin(app, s.device, wrong));
    await stampByPin(app, s.device, s.pin);
    for (let i = 0; i < 4; i++) expect(await code(stampByPin(app, s.device, wrong))).toBe("wrong");
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("ok");
  });

  it("viele Fehler in einer Stunde sperren, auch mit richtigen PINs dazwischen", async () => {
    const s = await setup();
    const wrong = s.pin === "000000" ? "111111" : "000000";
    for (let n = 1; n <= 15; n++) {
      expect(await code(stampByPin(app, s.device, wrong))).toBe("wrong");
      if (n % 4 === 0) expect(await code(stampByPin(app, s.device, s.pin))).toBe("ok");
    }
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("locked");
    await admin.query("update terminals set pin_locked_until = now() - interval '1 second'");
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("ok");
  });

  it("aus, solange das Terminal PIN nicht erlaubt; ungültige Formate", async () => {
    const s = await setup(false);
    expect(await code(stampByPin(app, s.device, s.pin))).toBe("off");
    await as(s.o.userId, (c) => setTerminalPinEnabled(c, s.o.userId, s.o.companyId, s.t.id, true));
    expect(await code(stampByPin(app, s.device, "12ab56"))).toBe("wrong");
    expect(await code(stampByPin(app, "fremd", s.pin))).toBe("off");
    expect(await code(as(s.e.userId, (c) => setTerminalPinEnabled(c, s.e.userId, s.o.companyId, s.t.id, false)))).toBe("forbidden");
  });

  it("neue PIN macht die alte ungültig; löschen sperrt; Leitung vergibt für andere", async () => {
    const s = await setup();
    const p2 = await as(s.o.userId, (c) => resetPin(c, s.o.userId, s.o.companyId, s.e.userId));
    if (p2 !== s.pin) expect(await code(stampByPin(app, s.device, s.pin))).toBe("wrong");
    await as(s.o.userId, (c) => clearPin(c, s.o.userId, s.o.companyId, s.e.userId));
    expect(await code(stampByPin(app, s.device, p2))).toBe("wrong");
  });

  it("Rechte und Mandantentrennung; PIN ist nie lesbar", async () => {
    const s = await setup();
    const other = await addMember(s.o.userId, s.o.companyId, "employee");
    expect(await code(as(other.userId, (c) => resetPin(c, other.userId, s.o.companyId, s.e.userId)))).toBe("forbidden");
    expect(await code(as(other.userId, (c) => clearPin(c, other.userId, s.o.companyId, s.e.userId)))).toBe("forbidden");
    const b = await makeCompany("B");
    expect(await code(as(b.userId, (c) => resetPin(c, b.userId, s.o.companyId, s.e.userId)))).toBe("forbidden");
    await expect(as(s.e.userId, (c) => c.query("select pin_hash from member_pins"))).rejects.toThrow();
    expect((await as(s.e.userId, (c) => listPins(c, s.o.companyId))).size).toBe(1);
    expect((await as(other.userId, (c) => listPins(c, s.o.companyId))).size).toBe(0);
    // Hash ist nicht die PIN
    const row = (await admin.query("select pin_hash from member_pins where user_id=$1", [s.e.userId])).rows[0];
    expect(row.pin_hash).toBe(pinHash(s.pin));
    expect(row.pin_hash).not.toContain(s.pin);
  });

  it("zwei Personen bekommen nie dieselbe PIN in einer Firma", async () => {
    const o = await makeCompany("A");
    const pins = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const m = await addMember(o.userId, o.companyId, "employee");
      pins.add(await as(o.userId, (c) => resetPin(c, o.userId, o.companyId, m.userId)));
    }
    expect(pins.size).toBe(12);
  });
});
