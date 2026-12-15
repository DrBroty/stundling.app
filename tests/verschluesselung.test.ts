import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, app, closeDb, makeCompany, addMember, resetDb, setupDb, PW } from "./helpers";
import { asUser } from "../src/lib/db";
import { migrate } from "../src/lib/migrate";
import { decryptField, encryptField, assertDataKey, DataKeyError } from "../src/lib/datacrypt";
import { encryptExisting } from "../src/lib/pii";
import { getProfile, updateProfile, exportOwnData } from "../src/lib/account";
import { getEmployment } from "../src/lib/employment";
import { createAbsence, listAbsences, setAttest } from "../src/lib/absence";

const key = () => randomBytes(32).toString("base64");
const as = <T,>(uid: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, uid, fn);
const prof = { name: "Mia M", street: "Weg 1", zip: "10115", city: "Berlin", phone: "0170 123", birthday: "1990-05-17" };

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const old: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}

describe("Feldverschlüsselung", () => {
  it("verschlüsselt, entschlüsselt, bindet an den Kontext", () => {
    const c = encryptField("Weg 1", "users:a");
    expect(c).not.toContain("Weg");
    expect(decryptField(c, "users:a")).toBe("Weg 1");
    expect(() => decryptField(c, "users:b")).toThrow(DataKeyError);
    expect(encryptField("x", "a")).not.toBe(encryptField("x", "a"));
  });
  it("manipulierter Wert und falscher Schlüssel schlagen fehl", () => {
    const c = encryptField("geheim", "a");
    // Ein Zeichen im Nutzdaten-Teil sicher verändern (früher: "AA" anhängen, in 1 von 4096 Fällen derselbe Wert).
    // Das erste Zeichen nach "v1:" gehört zum IV und hat alle 6 Bit in Gebrauch.
    const i = c.indexOf(":") + 1;
    const tampered = c.slice(0, i) + (c[i] === "A" ? "B" : "A") + c.slice(i + 1);
    expect(tampered).not.toBe(c);
    expect(() => decryptField(tampered, "a")).toThrow();
    expect(() => withEnv({ DATA_KEY: key() }, () => decryptField(c, "a"))).toThrow(DataKeyError);
  });
  it("ohne oder mit ungültigem Schlüssel: klarer Fehler, nie Klartext", () => {
    expect(() => withEnv({ DATA_KEY: undefined }, () => encryptField("x", "a"))).toThrow(/DATA_KEY fehlt/);
    expect(() => withEnv({ DATA_KEY: undefined }, assertDataKey)).toThrow(DataKeyError);
    expect(() => withEnv({ DATA_KEY: "kurz" }, assertDataKey)).toThrow(/32 Byte/);
  });
  it("Rotation: alte Werte bleiben mit DATA_KEY_V1 lesbar", () => {
    const k1 = process.env.DATA_KEY!;
    const c = encryptField("alt", "a");
    withEnv({ DATA_KEY: key(), DATA_KEY_VERSION: "2", DATA_KEY_V1: k1 }, () => {
      expect(decryptField(c, "a")).toBe("alt");
      expect(encryptField("neu", "a").startsWith("v2:")).toBe(true);
    });
    expect(() => withEnv({ DATA_KEY: key(), DATA_KEY_VERSION: "2" }, () => decryptField(c, "a"))).toThrow(/DATA_KEY_V1/);
  });
});

describe("Personendaten und Krankmeldungen in der DB", () => {
  beforeAll(setupDb);
  beforeEach(resetDb);
  afterAll(closeDb);

  it("liegt nie im Klartext in der Datenbank, ist aber lesbar", async () => {
    const o = await makeCompany("Kita");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(e.userId, (c) => updateProfile(c, e.userId, prof));
    const row = (await admin.query("select * from users where id=$1", [e.userId])).rows[0];
    expect(JSON.stringify(row)).not.toMatch(/Weg 1|10115|Berlin|0170|1990/);
    expect(row.pii_enc).toStartWith("v1:");
    expect(await as(e.userId, (c) => getProfile(c, e.userId))).toEqual(prof);
    expect(await as(o.userId, (c) => getEmployment(c, o.companyId, e.userId, 2027))).toMatchObject({ street: "Weg 1", birthday: "1990-05-17" });
    expect((await as(e.userId, (c) => exportOwnData(c, e.userId))).konto).toMatchObject({ street: "Weg 1", phone: "0170 123" });
  });

  it("Krankmeldung: Notiz und Attest verschlüsselt, Urlaubsnotiz bleibt lesbar", async () => {
    const o = await makeCompany("Kita");
    const e = await addMember(o.userId, o.companyId, "employee");
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "krank", from: "2027-03-01", to: "2027-03-03", note: "Magen-Darm", attest: "nachgereicht" }));
    let row = (await admin.query("select note, attest, med_enc from absences where id=$1", [id])).rows[0];
    expect(row).toMatchObject({ note: "", attest: "keiner" });
    expect(row.med_enc).not.toContain("Magen");
    expect((await as(o.userId, (c) => listAbsences(c, o.companyId, { userId: e.userId })))[0]).toMatchObject({ note: "Magen-Darm", attest: "nachgereicht" });
    await as(o.userId, (c) => setAttest(c, o.userId, o.companyId, id, "liegt_vor"));
    expect((await as(e.userId, (c) => listAbsences(c, o.companyId, { userId: e.userId })))[0]).toMatchObject({ note: "Magen-Darm", attest: "liegt_vor" });
    row = (await admin.query("select note, attest from absences where id=$1", [id])).rows[0];
    expect(row).toMatchObject({ note: "", attest: "keiner" });
    await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "urlaub", from: "2027-04-05", to: "2027-04-06", note: "Ostern" }));
    expect((await admin.query("select note from absences where type='urlaub'")).rows[0].note).toBe("Ostern");
  });

  it("kopierter Wert in eine andere Zeile ist unlesbar", async () => {
    const o = await makeCompany("Kita");
    const a = await addMember(o.userId, o.companyId, "employee");
    const b = await addMember(o.userId, o.companyId, "employee");
    await as(a.userId, (c) => updateProfile(c, a.userId, prof));
    await admin.query("update users set pii_enc=(select pii_enc from users where id=$1) where id=$2", [a.userId, b.userId]);
    await expect(as(b.userId, (c) => getProfile(c, b.userId))).rejects.toThrow(DataKeyError);
  });

  it("Bestandsdaten: Migration 018 auf Datenbank mit Daten, nichts geht verloren", async () => {
    // Zustand vor 018 nachbauen: Spalten weg, Daten im Klartext
    const o = await makeCompany("Kita");
    const e = await addMember(o.userId, o.companyId, "employee");
    const e2 = await addMember(o.userId, o.companyId, "employee");
    await admin.query("delete from schema_migrations where name='018_verschluesselung.sql'");
    await admin.query("alter table users drop column pii_enc");
    await admin.query("alter table absences drop column med_enc");
    await admin.query("update users set street='Weg 1', zip='10115', city='Berlin', phone='0170 123', birthday='1990-05-17' where id=$1", [e.userId]);
    const abs = (await admin.query(
      `insert into absences(company_id,user_id,type,from_day,to_day,status,note,attest) values ($1,$2,'krank','2027-03-01','2027-03-02','gemeldet','Grippe','liegt_vor') returning id`,
      [o.companyId, e.userId])).rows[0].id;
    // Migration + Verschlüsseln
    expect(await migrate(admin)).toEqual(["018_verschluesselung.sql"]);
    // Vor dem Verschlüsseln liest die App den Klartext weiter (Rückfall)
    expect(await as(e.userId, (c) => getProfile(c, e.userId))).toMatchObject({ street: "Weg 1", birthday: "1990-05-17" });
    expect(await encryptExisting(admin)).toEqual({ users: 1, absences: 1 });
    const u = (await admin.query("select street, zip, city, phone, birthday, pii_enc from users where id=$1", [e.userId])).rows[0];
    expect(u).toMatchObject({ street: "", zip: "", city: "", phone: "", birthday: null });
    expect(u.pii_enc).toStartWith("v1:");
    expect(await as(e.userId, (c) => getProfile(c, e.userId))).toEqual({ ...prof, name: expect.any(String) });
    expect((await as(o.userId, (c) => listAbsences(c, o.companyId, { userId: e.userId })))[0]).toMatchObject({ id: abs, note: "Grippe", attest: "liegt_vor" });
    expect((await admin.query("select note, attest from absences where id=$1", [abs])).rows[0]).toEqual({ note: "", attest: "keiner" });
    // zweiter Lauf ändert nichts; Personen ohne Daten bleiben unberührt
    expect(await encryptExisting(admin)).toEqual({ users: 0, absences: 0 });
    expect((await admin.query("select pii_enc from users where id=$1", [e2.userId])).rows[0].pii_enc).toBeNull();
    // Rotation: neue Version verschlüsselt alles neu, nichts geht verloren
    const k1 = process.env.DATA_KEY!;
    await withEnvAsync({ DATA_KEY: key(), DATA_KEY_VERSION: "2", DATA_KEY_V1: k1 }, async () => {
      expect(await encryptExisting(admin)).toEqual({ users: 1, absences: 1 });
      expect(await as(e.userId, (c) => getProfile(c, e.userId))).toMatchObject({ street: "Weg 1" });
      expect((await admin.query("select pii_enc from users where id=$1", [e.userId])).rows[0].pii_enc).toStartWith("v2:");
    });
  });

  it("Konto löschen entfernt auch die verschlüsselten Daten", async () => {
    const { deleteAccount } = await import("../src/lib/account");
    const o = await makeCompany("Kita");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(e.userId, (c) => updateProfile(c, e.userId, prof));
    await as(e.userId, (c) => deleteAccount(c, e.userId, PW));
    expect((await admin.query("select pii_enc from users where id=$1", [e.userId])).rows[0].pii_enc).toBeNull();
  });
});

async function withEnvAsync(env: Record<string, string>, fn: () => Promise<void>) {
  const old: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; process.env[k] = env[k]; }
  try { await fn(); } finally { for (const k of Object.keys(old)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}
