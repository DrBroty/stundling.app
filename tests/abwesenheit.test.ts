import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  absentHint, absentShifts, cancelAbsence, createAbsence, decideAbsence, freeDays, listAbsences, setAttest, setCarryover, setVacationDays, teamAbsences,
  vacationBalance, type AbsenceInput,
} from "../src/lib/absence";
import { loadMonth } from "../src/lib/worktime";
import { createShift } from "../src/lib/plan";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const urlaub = (from: string, to: string, extra: Partial<AbsenceInput> = {}): AbsenceInput => ({ type: "urlaub", from, to, note: "", ...extra });
const setup = async () => {
  const o = await makeCompany("A");
  const m = await addMember(o.userId, o.companyId, "manager");
  const e = await addMember(o.userId, o.companyId, "employee");
  const f = await addMember(o.userId, o.companyId, "employee");
  return { o, m, e, f, cid: o.companyId };
};
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

describe("Urlaub", () => {
  it("Antrag: beantragt, Resturlaub sinkt, Genehmigung durch Leitung, Mitarbeiter kann nicht genehmigen", async () => {
    const { m, e, f, cid } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05")));
    let b = await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027));
    expect(b).toMatchObject({ entitlement: 30, taken: 0, planned: 5, remaining: 25 });
    expect(await code(as(f.userId, (c) => decideAbsence(c, f.userId, cid, id, true, "")))).toBe("forbidden");
    expect(await code(as(e.userId, (c) => decideAbsence(c, e.userId, cid, id, true, "")))).toBe("forbidden");
    await as(m.userId, (c) => decideAbsence(c, m.userId, cid, id, true, "Schönen Urlaub"));
    b = await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027));
    expect(b).toMatchObject({ taken: 5, planned: 0, remaining: 25 });
    const [a] = await as(e.userId, (c) => listAbsences(c, cid, { userId: e.userId }));
    expect(a).toMatchObject({ status: "genehmigt", decisionNote: "Schönen Urlaub", days: 5 });
    expect(await code(as(m.userId, (c) => decideAbsence(c, m.userId, cid, id, false, "Doch nicht")))).toBe("invalid"); // schon entschieden
  });

  it("Ablehnung braucht einen Grund, abgelehnter Urlaub zählt nicht", async () => {
    const { m, e, cid } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05")));
    expect(await code(as(m.userId, (c) => decideAbsence(c, m.userId, cid, id, false, "")))).toBe("invalid");
    await as(m.userId, (c) => decideAbsence(c, m.userId, cid, id, false, "Zu viele fehlen"));
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).remaining).toBe(30);
  });

  it("Feiertage und Wochenenden zählen nicht als Urlaubstage", async () => {
    const { e, cid } = await setup();
    await admin.query("update companies set state='BE' where id=$1", [cid]);
    // 2027-03-08 (Mo, Frauentag in Berlin) bis 2027-03-12 (Fr): 4 Arbeitstage
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-08", "2027-03-14")));
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).planned).toBe(4);
  });

  it("zu wenig Resturlaub wird abgelehnt, Übertrag und Anspruch wirken", async () => {
    const { m, e, cid } = await setup();
    await as(m.userId, (c) => setVacationDays(c, m.userId, cid, e.userId, 2));
    expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05"))))).toBe("no_balance");
    await as(m.userId, (c) => setCarryover(c, m.userId, cid, e.userId, 2027, 3));
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05")));
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).remaining).toBe(0);
    expect(await code(as(e.userId, (c) => setVacationDays(c, e.userId, cid, e.userId, 99)))).toBe("forbidden");
    expect(await code(as(e.userId, (c) => setCarryover(c, e.userId, cid, e.userId, 2027, 99)))).toBe("forbidden");
  });

  it("Überschneidung wird abgelehnt, storniert gibt Tage frei", async () => {
    const { e, cid } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05")));
    expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-04", "2027-03-08"))))).toBe("overlap");
    await as(e.userId, (c) => cancelAbsence(c, e.userId, cid, id));
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).remaining).toBe(30);
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-04", "2027-03-08")));
  });

  it("Eingaben: Ende vor Beginn, nur Wochenende, Datum kaputt", async () => {
    const { e, cid } = await setup();
    const t = (a: string, b: string) => code(as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub(a, b))));
    expect(await t("2027-03-05", "2027-03-01")).toBe("invalid");
    expect(await t("2027-03-06", "2027-03-07")).toBe("invalid");
    expect(await t("morgen", "übermorgen")).toBe("invalid");
  });

  it("Leitung trägt für andere ein: gilt sofort als genehmigt; Mitarbeiter nicht für andere", async () => {
    const { m, e, f, cid } = await setup();
    await as(m.userId, (c) => createAbsence(c, m.userId, cid, urlaub("2027-03-01", "2027-03-02", { userId: e.userId })));
    expect((await as(e.userId, (c) => listAbsences(c, cid, { userId: e.userId })))[0].status).toBe("genehmigt");
    expect(await code(as(f.userId, (c) => createAbsence(c, f.userId, cid, urlaub("2027-04-01", "2027-04-02", { userId: e.userId }))))).toBe("forbidden");
  });

  it("Leitung kann den eigenen Antrag nicht selbst genehmigen, der Inhaber schon", async () => {
    const { o, m, cid } = await setup();
    const id = await as(m.userId, (c) => createAbsence(c, m.userId, cid, urlaub("2027-03-01", "2027-03-02")));
    expect(await code(as(m.userId, (c) => decideAbsence(c, m.userId, cid, id, true, "")))).toBe("forbidden");
    await as(o.userId, (c) => decideAbsence(c, o.userId, cid, id, true, ""));
    const oid = await as(o.userId, (c) => createAbsence(c, o.userId, cid, urlaub("2027-05-03", "2027-05-04")));
    await as(o.userId, (c) => decideAbsence(c, o.userId, cid, oid, true, ""));
  });

  it("Datenbank schützt auch ohne App-Logik: Mitarbeiter kann sich nichts genehmigen", async () => {
    const { e, cid } = await setup();
    await as(e.userId, async (c) => {
      await c.query("savepoint x");
      const r = await c.query(
        `insert into absences(company_id,user_id,type,from_day,to_day,status,created_by) values ($1,$2,'urlaub','2027-06-01','2027-06-02','genehmigt',$2)`,
        [cid, e.userId],
      ).then(() => "ok", (err) => err.code);
      expect(r).toBe("42501");
    });
  });
});

describe("Krankmeldung", () => {
  it("gilt sofort, Attest-Hinweis änderbar, Kollegen sehen nur „abwesend“", async () => {
    const { m, e, f, cid } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, { type: "krank", from: "2027-03-01", to: "2027-03-03", note: "", attest: "nachgereicht" }));
    const [a] = await as(e.userId, (c) => listAbsences(c, cid, { userId: e.userId }));
    expect(a).toMatchObject({ status: "gemeldet", attest: "nachgereicht" });
    await as(e.userId, (c) => setAttest(c, e.userId, cid, id, "liegt_vor"));
    expect((await as(m.userId, (c) => listAbsences(c, cid, { userId: e.userId })))[0].attest).toBe("liegt_vor");
    // Kollege sieht nichts in der Liste, im Teamkalender nur „abwesend“
    expect(await as(f.userId, (c) => listAbsences(c, cid))).toHaveLength(0);
    const kf = await as(f.userId, (c) => teamAbsences(c, cid, "2027-03-01", "2027-03-31"));
    expect(kf).toEqual([{ userId: e.userId, name: expect.any(String), kind: "abwesend", from: "2027-03-01", to: "2027-03-03" }]);
    const km = await as(m.userId, (c) => teamAbsences(c, cid, "2027-03-01", "2027-03-31"));
    expect(km[0].kind).toBe("krank");
    // Krank zählt nicht als Urlaub
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).remaining).toBe(30);
  });

  it("Attest-Hinweis nur bei Krankmeldung", async () => {
    const { e, cid } = await setup();
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-02")));
    expect(await code(as(e.userId, (c) => setAttest(c, e.userId, cid, id, "liegt_vor")))).toBe("not_found");
  });
});

describe("Soll und Überstundenkonto", () => {
  it("Feiertag, Urlaub und Krankheit nehmen das Soll heraus", async () => {
    const { m, e, cid } = await setup();
    await admin.query("update companies set state='BE' where id=$1", [cid]);
    await admin.query("insert into member_settings(company_id,user_id,start_date) values ($1,$2,'2026-01-01') on conflict (company_id,user_id) do update set start_date='2026-01-01'", [cid, e.userId]);
    const before = await as(e.userId, (c) => loadMonth(c, cid, e.userId, "2026-03", new Date("2026-04-01T10:00:00Z")));
    const sollMarch = before!.overview.sollMin;
    // März 2026: 22 Arbeitstage, Frauentag (8.3. ist Sonntag) fällt auf Sonntag
    expect(sollMarch).toBe(22 * 480);
    await as(m.userId, (c) => createAbsence(c, m.userId, cid, urlaub("2026-03-02", "2026-03-04", { userId: e.userId })));
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, { type: "krank", from: "2026-03-09", to: "2026-03-09", note: "" }));
    const after = await as(e.userId, (c) => loadMonth(c, cid, e.userId, "2026-03", new Date("2026-04-01T10:00:00Z")));
    expect(after!.overview.sollMin).toBe(18 * 480);
    expect(after!.overview.days.find((d) => d.day === "2026-03-03")!.label).toBe("Urlaub");
    expect(after!.overview.days.find((d) => d.day === "2026-03-09")!.label).toBe("Krankmeldung");
    const fd = await as(e.userId, (c) => freeDays(c, cid, e.userId, "2026-04-01", "2026-04-07"));
    expect([...fd.entries()]).toEqual([["2026-04-03", "Karfreitag"], ["2026-04-06", "Ostermontag"]]);
  });
});

describe("Mandantentrennung", () => {
  it("Fremde Firma sieht und ändert nichts; Mitarbeiter sehen nur eigene Anträge", async () => {
    const { e, f, cid } = await setup();
    const other = await makeCompany("B");
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, cid, urlaub("2027-03-01", "2027-03-05")));
    expect(await as(other.userId, (c) => listAbsences(c, cid))).toHaveLength(0);
    expect(await as(f.userId, (c) => listAbsences(c, cid))).toHaveLength(0);
    expect(await as(other.userId, (c) => teamAbsences(c, cid, "2027-01-01", "2027-12-31"))).toHaveLength(0);
    expect(await code(as(other.userId, (c) => cancelAbsence(c, other.userId, cid, id)))).toBe("forbidden");
    expect(await code(as(other.userId, (c) => decideAbsence(c, other.userId, cid, id, true, "")))).toBe("forbidden");
    expect(await code(as(f.userId, (c) => cancelAbsence(c, f.userId, cid, id)))).toBe("not_found"); // fremder Antrag ist für Kollegen unsichtbar
    expect((await admin.query("select status from absences where id=$1", [id])).rows[0].status).toBe("beantragt");
    // direkter Zugriff ohne Benutzerkontext
    expect((await app.query("select * from absences")).rowCount).toBe(0);
    expect((await app.query("select * from vacation_carryover")).rowCount).toBe(0);
  });

  it("Antrag für eine Person aus fremder Firma wird abgelehnt", async () => {
    const { m, cid } = await setup();
    const other = await makeCompany("B");
    expect(await code(as(m.userId, (c) => createAbsence(c, m.userId, cid, urlaub("2027-03-01", "2027-03-02", { userId: other.userId }))))).not.toBe("ok");
  });
});

const krank = (from: string, to: string, extra: Partial<AbsenceInput> = {}): AbsenceInput => ({ type: "krank", from, to, note: "", attest: "nachgereicht", ...extra });
const spans = async (u: string, cid: string) =>
  (await as(u, (c) => listAbsences(c, cid, { userId: u }))).filter((a) => a.status !== "storniert").map((a) => `${a.type} ${a.from} ${a.to} ${a.status}`).sort();

describe("Was Kollegen sehen", () => {
  it("Kollegen sehen nie die Art, die Person selbst und die Leitung schon; Ausgeschiedene fehlen", async () => {
    const { o, m, e, f, cid } = await setup();
    let d = 1;
    for (const type of ["urlaub", "sonder", "ausgleich", "krank"] as const) {
      const day = `2027-03-0${d++}`;
      await as(m.userId, (c) => createAbsence(c, m.userId, cid, { type, from: day, to: day, note: "", userId: e.userId }));
    }
    const kinds = async (u: string) => (await as(u, (c) => teamAbsences(c, cid, "2027-03-01", "2027-03-31"))).map((a) => a.kind);
    expect(await kinds(f.userId)).toEqual(["abwesend", "abwesend", "abwesend", "abwesend"]);
    expect(await kinds(e.userId)).toEqual(["urlaub", "sonder", "ausgleich", "krank"]);
    expect(await kinds(o.userId)).toEqual(["urlaub", "sonder", "ausgleich", "krank"]);
    await admin.query("delete from memberships where company_id=$1 and user_id=$2", [cid, e.userId]);
    expect(await kinds(o.userId)).toEqual([]);
  });
});

describe("Krank im Urlaub (§ 9 BUrlG)", () => {
  const approved = async (from: string, to: string) => {
    const s = await setup();
    const id = await as(s.e.userId, (c) => createAbsence(c, s.e.userId, s.cid, urlaub(from, to)));
    await as(s.m.userId, (c) => decideAbsence(c, s.m.userId, s.cid, id, true, "ok"));
    return { ...s, id };
  };

  it("teilt den Urlaub, die Tage kommen zurück", async () => {
    const { e, cid } = await approved("2027-03-01", "2027-03-12"); // 10 Arbeitstage
    const info: { shortened?: number } = {};
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-03-03", "2027-03-04"), info));
    expect(info.shortened).toBe(1);
    expect(await spans(e.userId, cid)).toEqual([
      "krank 2027-03-03 2027-03-04 gemeldet", "urlaub 2027-03-01 2027-03-02 genehmigt", "urlaub 2027-03-05 2027-03-12 genehmigt",
    ]);
    expect(await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).toMatchObject({ taken: 8, remaining: 22 });
  });

  it("kürzt am Anfang und am Ende, ganz überdeckter Urlaub wird storniert", async () => {
    const { m, e, cid } = await approved("2027-03-01", "2027-03-05");
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-03-05", "2027-03-08")));
    await as(m.userId, (c) => createAbsence(c, m.userId, cid, krank("2027-02-26", "2027-03-01", { userId: e.userId })));
    expect(await spans(e.userId, cid)).toContain("urlaub 2027-03-02 2027-03-04 genehmigt");
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-03-02", "2027-03-04")));
    expect((await spans(e.userId, cid)).filter((x) => x.startsWith("urlaub"))).toEqual([]);
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).taken).toBe(0);
  });

  it("ohne Attest bleibt der Urlaub, zweite Krankmeldung und Sonderurlaub blockieren", async () => {
    const { m, e, cid } = await approved("2027-03-01", "2027-03-05");
    expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-03-02", "2027-03-02", { attest: "keiner" }))))).toBe("attest");
    expect(await spans(e.userId, cid)).toEqual(["urlaub 2027-03-01 2027-03-05 genehmigt"]);
    await as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-04-01", "2027-04-01")));
    expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-04-01", "2027-04-02"))))).toBe("overlap");
    await as(m.userId, (c) => createAbsence(c, m.userId, cid, { type: "sonder", from: "2027-05-04", to: "2027-05-04", note: "", userId: e.userId }));
    expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, krank("2027-05-03", "2027-05-05"))))).toBe("overlap");
  });

  it("fremden Urlaub kann niemand kürzen: weder Kollegen noch eine andere Firma", async () => {
    const { e, f, cid } = await approved("2027-03-01", "2027-03-05");
    const b = await makeCompany("B");
    for (const u of [f.userId, b.userId])
      expect(await code(as(u, (c) => c.query("select absence_make_room($1,$2,'2027-03-01','2027-03-05')", [cid, e.userId])))).toBe("ERR:42501");
    expect(await spans(e.userId, cid)).toEqual(["urlaub 2027-03-01 2027-03-05 genehmigt"]);
  });
});

describe("Stornieren und Eingaben", () => {
  it("begonnenen Urlaub kann nur die Leitung (oder der Inhaber selbst) stornieren", async () => {
    const { o, m, e, cid } = await setup();
    const mk = (by: string, who: string, from: string, to: string) => as(by, (c) => createAbsence(c, by, cid, urlaub(from, to, { userId: who })));
    const today = new Date(), day = (n: number) => new Date(today.getTime() + n * 86_400_000).toISOString().slice(0, 10);
    const a = await mk(m.userId, e.userId, day(-10), day(3)), b = await mk(m.userId, e.userId, day(10), day(17));
    expect(await code(as(e.userId, (c) => cancelAbsence(c, e.userId, cid, a)))).toBe("started");
    expect(await code(as(e.userId, (c) => c.query("update absences set status='storniert' where id=$1", [a])))).toBe("ERR:42501"); // auch direkt nicht
    expect(await code(as(e.userId, (c) => cancelAbsence(c, e.userId, cid, b)))).toBe("ok");
    expect(await code(as(m.userId, (c) => cancelAbsence(c, m.userId, cid, a)))).toBe("ok");
    const own = await mk(o.userId, m.userId, day(-10), day(3));
    expect(await code(as(m.userId, (c) => cancelAbsence(c, m.userId, cid, own)))).toBe("started");
    expect(await code(as(o.userId, (c) => cancelAbsence(c, o.userId, cid, own)))).toBe("ok");
  });

  it("unsinnige Jahre und zu lange Zeiträume werden sofort abgelehnt", async () => {
    const { e, cid } = await setup();
    const t = Date.now();
    for (const [f, to] of [["0100-01-01", "9999-12-31"], ["2027-01-01", "9999-12-31"], ["2027-01-01", "2028-06-01"], ["1999-12-31", "2000-01-03"]])
      expect(await code(as(e.userId, (c) => createAbsence(c, e.userId, cid, krank(f, to))))).toBe("invalid");
    expect(Date.now() - t).toBeLessThan(500);
  });

  it("Schichten in einer Abwesenheit werden gemeldet, Kollegen sehen nur eigene", async () => {
    const { m, e, f, cid } = await setup();
    await as(m.userId, (c) => createAbsence(c, m.userId, cid, urlaub("2027-03-01", "2027-03-05", { userId: e.userId })));
    const mk = (day: string, start: string, end: string, userId: string) =>
      as(m.userId, (c) => createShift(c, m.userId, cid, { day, start, end, breakMinutes: 0, userId, locationId: null, title: "", note: "" }));
    await mk("2027-03-01", "00:00", "06:00", e.userId);
    await mk("2027-02-28", "22:00", "06:00", f.userId);
    await mk("2027-03-05", "22:00", "06:00", e.userId);
    await mk("2027-03-06", "00:00", "05:00", f.userId);
    expect(await as(m.userId, (c) => absentShifts(c, cid, "2027-02-22", "2027-03-07"))).toHaveLength(2);
    expect(await as(m.userId, (c) => absentHint(c, cid, "2027-03-01", "2027-03-01", e.userId))).toContain("1 Schicht");
    expect(await as(m.userId, (c) => absentHint(c, cid, "2027-03-02", "2027-03-04"))).toBe("");
    expect(await as(f.userId, (c) => absentShifts(c, cid, "2027-02-22", "2027-03-07"))).toEqual([]);
  });
});
