import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomBytes } from "node:crypto";
import { admin, app, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import {
  AppError, createPasswordReset, createSession, getSessionUser, isResetTokenValid, loginWithPassword, resetPassword,
} from "../src/lib/service";
import { mailTexts, resetLink, sendMail, setMailSender, type Mail } from "../src/lib/mail";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.message}`));
const newPw = () => randomBytes(12).toString("hex");

describe("Passwort zurücksetzen", () => {
  it("unbekannte Adresse: kein Token, kein Fehler", async () => {
    expect(await createPasswordReset(app, "nobody@x.test")).toBeNull();
    expect(await createPasswordReset(app, "kaputt")).toBeNull();
  });
  it("setzt Passwort, Token nur einmal nutzbar, alte Sitzungen enden", async () => {
    const o = await makeCompany("A", "a@a.test");
    const s = await createSession(app, o.userId);
    const r = (await createPasswordReset(app, "A@a.test"))!;
    expect(await isResetTokenValid(app, r.token)).toBe(true);
    const pw = newPw();
    await resetPassword(app, r.token, pw);
    expect(await loginWithPassword(app, "a@a.test", pw)).toBe(o.userId);
    expect(await code(loginWithPassword(app, "a@a.test", PW))).toBe("bad_login");
    expect(await getSessionUser(app, s.token)).toBeNull();
    expect(await code(resetPassword(app, r.token, newPw()))).toBe("reset_invalid");
    expect(await isResetTokenValid(app, r.token)).toBe(false);
  });
  it("abgelaufener Token wird abgelehnt", async () => {
    await makeCompany("A", "a@a.test");
    const r = (await createPasswordReset(app, "a@a.test"))!;
    await admin.query("update password_resets set expires_at = now() - interval '1 second'");
    expect(await code(resetPassword(app, r.token, newPw()))).toBe("reset_invalid");
  });
  it("neuer Antrag macht den alten Token ungültig", async () => {
    await makeCompany("A", "a@a.test");
    const r1 = (await createPasswordReset(app, "a@a.test"))!;
    const r2 = (await createPasswordReset(app, "a@a.test"))!;
    expect(await isResetTokenValid(app, r1.token)).toBe(false);
    expect(await isResetTokenValid(app, r2.token)).toBe(true);
  });
  it("zu kurzes Passwort: Token bleibt gültig", async () => {
    await makeCompany("A", "a@a.test");
    const r = (await createPasswordReset(app, "a@a.test"))!;
    expect(await code(resetPassword(app, r.token, "kurz"))).toBe("invalid");
    expect(await isResetTokenValid(app, r.token)).toBe(true);
  });
  it("Token gilt nur für die eigene Person (Passwort der anderen bleibt)", async () => {
    await makeCompany("A", "a@a.test");
    await makeCompany("B", "b@b.test");
    const r = (await createPasswordReset(app, "a@a.test"))!;
    await resetPassword(app, r.token, newPw());
    expect(await loginWithPassword(app, "b@b.test", PW)).toBeTruthy();
  });
  it("in der Datenbank steht nur der Hash des Tokens", async () => {
    await makeCompany("A", "a@a.test");
    const r = (await createPasswordReset(app, "a@a.test"))!;
    expect((await admin.query("select 1 from password_resets where token_hash=$1", [r.token])).rowCount).toBe(0);
  });
});

describe("Mail", () => {
  it("Reset-Mail enthält den Link, Versand über Sender", async () => {
    const sent: Mail[] = [];
    setMailSender(async (m) => void sent.push(m));
    await sendMail({ to: "a@a.test", ...mailTexts.reset(resetLink("tok123")) });
    setMailSender(null);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("/reset/tok123");
    expect(sent[0].subject).toContain("Passwort");
  });
  it("Willkommensmail nennt Name, Firma und Link", () => {
    const m = mailTexts.welcome("Max", "Muster GmbH", "https://mein.stundling.app/app");
    expect(m.subject).toContain("Willkommen");
    expect(m.text).toContain("Max");
    expect(m.text).toContain("Muster GmbH");
    expect(m.text).toContain("https://mein.stundling.app/app");
  });
  it("ohne SMTP-Konfiguration: loggt und meldet false", async () => {
    delete process.env.EMAIL_SMTP_URL;
    expect(await sendMail({ to: "a@a.test", subject: "x", text: "y" })).toBe(false);
  });
});
