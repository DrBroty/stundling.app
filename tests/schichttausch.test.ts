import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, admin, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { createShift, getShift, setPublished } from "../src/lib/plan";
import { decideSwap, listSwaps, offerSwap, takeSwap, withdrawSwap } from "../src/lib/swap";
import { createAbsence } from "../src/lib/absence";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const DAY = "2030-03-04"; // weit in der Zukunft (Montag)

async function setup() {
  const o = await makeCompany("A");
  const a = await addMember(o.userId, o.companyId, "employee");
  const b = await addMember(o.userId, o.companyId, "employee");
  const m = await addMember(o.userId, o.companyId, "manager");
  const mk = async (userId: string, start = "08:00", end = "12:00", publish = true) => {
    await as(o.userId, (c) => createShift(c, o.userId, o.companyId, { day: DAY, start, end, breakMinutes: 0, userId, locationId: null, title: "Früh", note: "" }));
    if (publish) await as(o.userId, (c) => setPublished(c, o.companyId, DAY, 1, true));
    return (await admin.query("select id from shifts where user_id=$1 order by starts_at desc limit 1", [userId])).rows[0].id as string;
  };
  return { o, a, b, m, mk };
}

describe("Schichttausch", () => {
  it("anbieten, übernehmen, genehmigen: Schicht wechselt die Person", async () => {
    const { o, a, b, mk } = await setup();
    const shift = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, shift, null, "Arzttermin"));
    await as(b.userId, (c) => takeSwap(c, id));
    expect((await getShiftOwner(shift))).toBe(a.userId); // noch nicht genehmigt
    await as(o.userId, (c) => decideSwap(c, id, true, "ok"));
    expect(await getShiftOwner(shift)).toBe(b.userId);
    const list = await as(a.userId, (c) => listSwaps(c, o.companyId));
    expect(list[0]).toMatchObject({ status: "genehmigt", fromUser: a.userId, toUser: b.userId, note: "Arzttermin", decisionNote: "ok" });
  });

  it("Ablehnen lässt die Schicht bei der Person", async () => {
    const { o, a, b, mk } = await setup();
    const shift = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, shift, b.userId, ""));
    await as(b.userId, (c) => takeSwap(c, id));
    await as(o.userId, (c) => decideSwap(c, id, false, "Besetzung"));
    expect(await getShiftOwner(shift)).toBe(a.userId);
    expect(await code(as(o.userId, (c) => decideSwap(c, id, true, "")))).toBe("closed");
  });

  it("Regeln: nur eigene veröffentlichte Schicht, nicht doppelt, nicht selbst übernehmen, gezielt nur für die gemeinte Person", async () => {
    const { o, a, b, m, mk } = await setup();
    const own = await mk(a.userId);
    const bs = await mk(b.userId, "13:00", "17:00");
    expect(await code(as(b.userId, (c) => offerSwap(c, own, null, "")))).toBe("forbidden"); // fremde Schicht
    const draft = await (async () => {
      await as(o.userId, (c) => createShift(c, o.userId, o.companyId, { day: "2030-03-05", start: "08:00", end: "12:00", breakMinutes: 0, userId: a.userId, locationId: null, title: "", note: "" }));
      return (await admin.query("select id from shifts where user_id=$1 and starts_at > '2030-03-05'", [a.userId])).rows[0].id as string;
    })();
    expect(await code(as(a.userId, (c) => offerSwap(c, draft, null, "")))).toBe("forbidden"); // Entwurf
    const id = await as(a.userId, (c) => offerSwap(c, own, b.userId, ""));
    expect(await code(as(a.userId, (c) => offerSwap(c, own, null, "")))).toBe("duplicate");
    expect(await code(as(a.userId, (c) => takeSwap(c, id)))).toBe("forbidden"); // selbst
    expect(await code(as(m.userId, (c) => takeSwap(c, id)))).toBe("forbidden"); // gezielt für b
    expect(await code(as(a.userId, (c) => offerSwap(c, bs, a.userId, "")))).toBe("forbidden");
    expect(await code(as(b.userId, (c) => decideSwap(c, id, true, "")))).toBe("closed"); // noch nicht angenommen
    await as(b.userId, (c) => takeSwap(c, id));
    expect(await code(as(b.userId, (c) => decideSwap(c, id, true, "")))).toBe("forbidden"); // Mitarbeiter entscheiden nicht
    expect(await code(as(a.userId, (c) => withdrawSwap(c, id)))).toBe("ok");
    expect(await code(as(b.userId, (c) => takeSwap(c, id)))).toBe("closed");
  });

  it("Überschneidung: Genehmigen scheitert, Schicht bleibt", async () => {
    const { o, a, b, mk } = await setup();
    const sa = await mk(a.userId, "08:00", "12:00");
    await mk(b.userId, "10:00", "14:00");
    const id = await as(a.userId, (c) => offerSwap(c, sa, null, ""));
    await as(b.userId, (c) => takeSwap(c, id));
    expect(await code(as(o.userId, (c) => decideSwap(c, id, true, "")))).toBe("overlap");
    expect(await getShiftOwner(sa)).toBe(a.userId);
  });

  it("Wer übernommen hat, kann abspringen; Leitung entscheidet nicht über eigenen Tausch", async () => {
    const { o, a, m, mk } = await setup();
    const sa = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, sa, null, ""));
    await as(m.userId, (c) => takeSwap(c, id));
    expect(await code(as(m.userId, (c) => decideSwap(c, id, true, "")))).toBe("forbidden"); // Leitung (nicht Inhaber) ist beteiligt
    await as(m.userId, (c) => withdrawSwap(c, id)); // springt ab: wieder offen
    expect((await as(a.userId, (c) => listSwaps(c, o.companyId)))[0]).toMatchObject({ status: "offen", toUser: null });
  });

  it("Geänderte Schicht: Genehmigung wird abgelehnt", async () => {
    const { o, a, b, mk } = await setup();
    const sa = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, sa, null, ""));
    await as(b.userId, (c) => takeSwap(c, id));
    await admin.query("update shifts set user_id = null where id = $1", [sa]);
    expect(await code(as(o.userId, (c) => decideSwap(c, id, true, "")))).toBe("changed");
  });

  it("Mandantentrennung", async () => {
    const { o, a, mk } = await setup();
    const other = await makeCompany("B");
    const sa = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, sa, null, ""));
    expect(await as(other.userId, (c) => listSwaps(c, o.companyId))).toHaveLength(0);
    expect(await code(as(other.userId, (c) => takeSwap(c, id)))).toBe("forbidden");
    expect(await code(as(other.userId, (c) => decideSwap(c, id, true, "")))).toBe("closed");
    await expect(as(a.userId, (c) => c.query("update shift_swaps set status = 'genehmigt'"))).rejects.toThrow();
    await expect(as(a.userId, (c) => c.query("insert into shift_swaps(company_id, shift_id, from_user) values ($1,$2,$3)", [o.companyId, sa, a.userId]))).rejects.toThrow();
    expect(await as(o.userId, (c) => getShift(c, sa))).not.toBeNull();
  });
});

async function getShiftOwner(id: string): Promise<string | null> {
  return (await admin.query("select user_id from shifts where id=$1", [id])).rows[0].user_id;
}

describe("Ablehnen und Abwesenheit", () => {
  it("ein gezieltes Angebot kann nur die gemeinte Person ablehnen, danach geht ein neues", async () => {
    const { o, a, b, m, mk } = await setup();
    const shift = await mk(a.userId);
    const id = await as(a.userId, (c) => offerSwap(c, shift, b.userId, ""));
    expect(await code(as(m.userId, (c) => withdrawSwap(c, id)))).toBe("forbidden");
    await as(b.userId, (c) => withdrawSwap(c, id));
    expect((await as(a.userId, (c) => listSwaps(c, o.companyId)))[0]).toMatchObject({ status: "abgelehnt", toUser: b.userId });
    expect(await getShiftOwner(shift)).toBe(a.userId);
    const open = await as(a.userId, (c) => offerSwap(c, shift, null, ""));
    expect(await code(as(b.userId, (c) => withdrawSwap(c, open)))).toBe("forbidden"); // offen für alle: nichts abzulehnen
  });

  it("wer an dem Tag Urlaub hat oder krank ist, kann nicht übernehmen; auch die Genehmigung prüft das", async () => {
    const { o, a, b, m, mk } = await setup();
    const id = await as(a.userId, async (c) => offerSwap(c, await mk(a.userId), null, ""));
    const off = (userId: string, type: "urlaub" | "krank") => as(o.userId, (c) => createAbsence(c, o.userId, o.companyId, { type, from: DAY, to: DAY, note: "", userId }));
    await off(m.userId, "urlaub");
    expect(await code(as(m.userId, (c) => takeSwap(c, id)))).toBe("absent");
    await as(b.userId, (c) => takeSwap(c, id));
    await off(b.userId, "krank");
    expect(await code(as(o.userId, (c) => decideSwap(c, id, true, "")))).toBe("absent");
    expect(await code(as(o.userId, (c) => decideSwap(c, id, false, "krank")))).toBe("ok");
  });
});
