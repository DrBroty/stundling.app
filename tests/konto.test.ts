import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  changePassword, confirmEmailChange, deleteAccount, deviceLabel, exportOwnData, listSessions, requestEmailChange,
  revokeOtherSessions, revokeSession, updateName,
} from "../src/lib/account";
import { createAbsence } from "../src/lib/absence";
import { createManualEntry } from "../src/lib/worktime";
import { AppError, createSession, getSessionUser, loginWithPassword, deleteSession } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.message}`));
const NEW = "ein-ganz-neues-passwort-1";

describe("Nutzerkonto", () => {
  it("Gerätename aus User-Agent, ohne IP", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0")).toBe("Firefox auf Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari/604.1")).toBe("Safari auf iPhone");
    expect(deviceLabel(null)).toBe("Unbekanntes Gerät");
  });

  it("Name ändern, leer wird abgelehnt", async () => {
    const o = await makeCompany("A");
    await asUser(app, o.userId, (c) => updateName(c, o.userId, "  Neue Frau  "));
    expect((await admin.query("select name from users where id=$1", [o.userId])).rows[0].name).toBe("Neue Frau");
    expect(await code(asUser(app, o.userId, (c) => updateName(c, o.userId, "  ")))).toBe("invalid");
  });

  it("Passwort ändern: altes Passwort nötig, andere Geräte enden, dieses bleibt", async () => {
    const o = await makeCompany("A", "a@a.test");
    const mine = await createSession(app, o.userId, "Dieses");
    const other = await createSession(app, o.userId, "Anderes");
    const myId = (await admin.query("select id from sessions where device='Dieses'")).rows[0].id;
    expect(await code(asUser(app, o.userId, (c) => changePassword(c, o.userId, "falsch", NEW, myId)))).toBe("bad_password");
    expect(await code(asUser(app, o.userId, (c) => changePassword(c, o.userId, PW, "kurz", myId)))).toBe("invalid");
    await asUser(app, o.userId, (c) => changePassword(c, o.userId, PW, NEW, myId));
    expect(await loginWithPassword(app, "a@a.test", NEW)).toBe(o.userId);
    expect(await code(loginWithPassword(app, "a@a.test", PW))).toBe("bad_login");
    expect(await getSessionUser(app, mine.token)).not.toBeNull();
    expect(await getSessionUser(app, other.token)).toBeNull();
  });

  it("E-Mail ändern: Passwort + Link nötig, vergebene Adresse verrät nichts", async () => {
    const o = await makeCompany("A", "a@a.test");
    await makeCompany("B", "b@b.test");
    expect(await code(asUser(app, o.userId, (c) => requestEmailChange(c, o.userId, "neu@a.test", "falsch")))).toBe("bad_password");
    expect(await asUser(app, o.userId, (c) => requestEmailChange(c, o.userId, "b@b.test", PW))).toBeNull();
    const r = (await asUser(app, o.userId, (c) => requestEmailChange(c, o.userId, "Neu@A.test", PW)))!;
    expect(r.email).toBe("neu@a.test");
    // vor der Bestätigung gilt noch die alte Adresse
    expect(await loginWithPassword(app, "a@a.test", PW)).toBe(o.userId);
    const res = await asUser(app, o.userId, (c) => confirmEmailChange(c, o.userId, r.token));
    expect(res).toEqual({ email: "neu@a.test", oldEmail: "a@a.test" });
    expect(await loginWithPassword(app, "neu@a.test", PW)).toBe(o.userId);
    expect(await code(asUser(app, o.userId, (c) => confirmEmailChange(c, o.userId, r.token)))).toBe("link_invalid");
  });

  it("E-Mail-Link: nicht für andere Person, nicht abgelaufen", async () => {
    const a = await makeCompany("A", "a@a.test");
    const b = await makeCompany("B", "b@b.test");
    const r = (await asUser(app, a.userId, (c) => requestEmailChange(c, a.userId, "neu@a.test", PW)))!;
    expect(await code(asUser(app, b.userId, (c) => confirmEmailChange(c, b.userId, r.token)))).toBe("link_invalid");
    await admin.query("update email_changes set expires_at = now() - interval '1 second'");
    expect(await code(asUser(app, a.userId, (c) => confirmEmailChange(c, a.userId, r.token)))).toBe("link_invalid");
  });

  it("Geräte: nur eigene sichtbar und beendbar, Abmelden per Token geht weiter", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    const sa = await createSession(app, a.userId, "A1");
    await createSession(app, a.userId, "A2");
    await createSession(app, b.userId, "B1");
    const list = await asUser(app, a.userId, (c) => listSessions(c, a.userId, sa.token));
    expect(list.map((s) => s.device).sort()).toEqual(["A1", "A2"]);
    expect(list.find((s) => s.device === "A1")!.current).toBe(true);
    const bId = (await admin.query("select id from sessions where device='B1'")).rows[0].id;
    await asUser(app, a.userId, (c) => revokeSession(c, a.userId, bId)); // fremde Sitzung: wirkungslos
    expect((await admin.query("select 1 from sessions where device='B1'")).rowCount).toBe(1);
    // ohne Benutzerkontext sieht die App-Rolle keine Sitzungen
    expect((await app.query("select * from sessions")).rowCount).toBe(0);
    await asUser(app, a.userId, (c) => revokeOtherSessions(c, a.userId, sa.token));
    expect((await admin.query("select 1 from sessions where user_id=$1", [a.userId])).rowCount).toBe(1);
    await deleteSession(app, sa.token);
    expect((await admin.query("select 1 from sessions where user_id=$1", [a.userId])).rowCount).toBe(0);
    expect((await admin.query("select 1 from sessions where device='B1'")).rowCount).toBe(1);
  });

  it("Konto löschen: Passwort nötig, anonymisiert, Zeiten bleiben bei der Firma", async () => {
    const o = await makeCompany("A", "a@a.test");
    const m = await addMember(o.userId, o.companyId, "employee", "m@a.test");
    await admin.query(
      "insert into work_entries(id,company_id,user_id,started_at,ended_at,source) values (gen_random_uuid(),$1,$2,'2026-01-05 07:00+00','2026-01-05 15:00+00','manual')",
      [o.companyId, m.userId],
    );
    await createSession(app, m.userId, "x");
    expect(await code(asUser(app, m.userId, (c) => deleteAccount(c, m.userId, "falsch")))).toBe("bad_password");
    await asUser(app, m.userId, (c) => deleteAccount(c, m.userId, PW));
    const u = (await admin.query("select name,email,password_hash from users where id=$1", [m.userId])).rows[0];
    expect(u.name).toBe("Gelöschte Person");
    expect(u.email).toContain("@geloescht.invalid");
    expect(u.password_hash).toBeNull();
    expect((await admin.query("select 1 from sessions where user_id=$1", [m.userId])).rowCount).toBe(0);
    expect((await admin.query("select 1 from work_entries where user_id=$1", [m.userId])).rowCount).toBe(1);
    expect(await code(loginWithPassword(app, "m@a.test", PW))).toBe("bad_login");
  });

  it("Konto löschen: alleiniger Inhaber mit Team muss erst übergeben, Einzelfirma verschwindet", async () => {
    const o = await makeCompany("A", "a@a.test");
    await addMember(o.userId, o.companyId, "employee");
    expect(await code(asUser(app, o.userId, (c) => deleteAccount(c, o.userId, PW)))).toBe("sole_owner");
    const solo = await makeCompany("Solo", "s@s.test");
    const r = await asUser(app, solo.userId, (c) => deleteAccount(c, solo.userId, PW));
    expect(r.companiesDeleted).toBe(1);
    expect((await admin.query("select 1 from companies where id=$1", [solo.companyId])).rowCount).toBe(0);
  });

  it("Datenexport enthält nur eigene Daten", async () => {
    const a = await makeCompany("A", "a@a.test");
    const b = await makeCompany("B", "b@b.test");
    for (const [co, u] of [[a.companyId, a.userId], [b.companyId, b.userId]])
      await admin.query(
        "insert into work_entries(id,company_id,user_id,started_at,ended_at,source) values (gen_random_uuid(),$1,$2,'2026-01-05 07:00+00','2026-01-05 15:00+00','manual')",
        [co, u],
      );
    const d = await asUser(app, a.userId, (c) => exportOwnData(c, a.userId));
    expect(d.konto.email).toBe("a@a.test");
    expect(d.zeiteintraege).toHaveLength(1);
    expect(JSON.stringify(d)).not.toContain("b@b.test");
    expect(JSON.stringify(d)).not.toContain("password");
  });

  it("Datenexport enthält auch Abwesenheiten, Buchungen, Protokoll, Tausch und Geräte, aber keinen PIN und keine fremden Zeilen", async () => {
    const o = await makeCompany("A");
    const a = await addMember(o.userId, o.companyId, "employee"), b = await addMember(o.userId, o.companyId, "employee");
    for (const [u, note] of [[a.userId, "Meine Notiz"], [b.userId, "Fremde Notiz"]]) {
      await asUser(app, u, (c) => createAbsence(c, u, o.companyId, { type: "krank", from: "2027-03-01", to: "2027-03-02", note, attest: "liegt_vor" }));
      await admin.query("insert into balance_bookings(company_id,user_id,day,minutes,kind,note) values ($1,$2,'2026-01-31',-60,'auszahlung',$3)", [o.companyId, u, note]);
      await admin.query("insert into member_pins(company_id,user_id,pin_hash) values ($1,$2,$3)", [o.companyId, u, `geheimer-hash-${u}`]);
      await admin.query("insert into push_subscriptions(user_id,endpoint,p256dh,auth,device) values ($1,$2,'k','geheim-auth',$3)", [u, `https://push.example/${u}`, note]);
      await asUser(app, u, (c) => createManualEntry(c, u, o.companyId, u, { day: "2026-01-05", start: "08:00", end: "12:00", breakMinutes: 0, note: "", reason: note }));
    }
    const d = await asUser(app, a.userId, (c) => exportOwnData(c, a.userId));
    expect(d.abwesenheiten).toHaveLength(1);
    expect(d.abwesenheiten[0]).toMatchObject({ art: "krank", von: "2027-03-01", notiz: "Meine Notiz", attest: "liegt_vor" });
    expect(d.stundenkonto_buchungen).toMatchObject([{ day: "2026-01-31", minutes: -60 }]);
    expect(d.stempel_pin).toHaveLength(1);
    expect(d.benachrichtigungen.geraete).toHaveLength(1);
    expect(d.aenderungsprotokoll.length).toBeGreaterThan(0);
    const text = JSON.stringify(d);
    for (const no of ["Fremde Notiz", "geheimer-hash", "geheim-auth", b.userId]) expect(text).not.toContain(no);
  });
});
