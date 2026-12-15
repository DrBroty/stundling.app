import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { asUser } from "./db";
import { migrate } from "./migrate";
import { acceptInvitationNewUser, createInvitation, registerOwner } from "./service";
import { createLocation, createShift, createTemplate, listLocations, setPublished } from "./plan";
import { createManualEntry } from "./worktime";
import { createAbsence, setVacationDays } from "./absence";
import { addDays, localDay, mondayOf, weekday } from "./time";

/**
 * Demo-Daten für demo.stundling.app. Läuft NUR im Demo-Container (eigene Datenbank, eigener Postgres,
 * eigener Schlüssel). Alles ist erfunden und wird jede Nacht gelöscht und neu angelegt.
 */
export const DEMO_LEITUNG = "anja@demo.stundling.app";
export const DEMO_TEAM = "lea@demo.stundling.app";

const TEAM = [
  { mail: "tom@demo.stundling.app", name: "Tom Krüger", role: "manager" as const },
  { mail: "sven@demo.stundling.app", name: "Sven Albrecht", role: "employee" as const },
  { mail: DEMO_TEAM, name: "Lea Hoffmann", role: "employee" as const },
  { mail: "mira@demo.stundling.app", name: "Mira Yildiz", role: "employee" as const },
  { mail: "jana@demo.stundling.app", name: "Jana Lorenz", role: "employee" as const },
  { mail: "ole@demo.stundling.app", name: "Ole Petersen", role: "employee" as const },
];

/** Löscht alles (Schema public) und legt die Tabellen neu an. Nur mit der Eigentümer-Verbindung der Demo-Datenbank. */
export async function resetDemoDb(admin: Pool) {
  await admin.query("drop schema public cascade; create schema public;");
  await migrate(admin);
}

const workdays = (from: string, n: number) => {
  const out: string[] = [];
  for (let d = from; out.length < n; d = addDays(d, 1)) if (weekday(d) >= 1 && weekday(d) <= 5) out.push(d);
  return out;
};

export async function seedDemo(app: Pool, now = new Date()) {
  const pw = randomBytes(24).toString("hex"); // niemand meldet sich mit Passwort an, die Demo hat eigene Knöpfe
  const today = localDay(now);
  const owner = await registerOwner(app, { email: DEMO_LEITUNG, name: "Anja Berger", password: pw, companyName: "Kita Sonnenkäfer" });
  const { userId: lead, companyId } = owner;
  const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

  const people: Record<string, string> = { anja: lead };
  for (const m of TEAM) {
    const { token } = await as(lead, (c) => createInvitation(c, lead, companyId, { email: m.mail, role: m.role }));
    people[m.mail.split("@")[0]] = (await acceptInvitationNewUser(app, token, { name: m.name, password: pw })).userId;
  }
  const staff = Object.values(people);
  await as(lead, async (c) => { for (const u of staff) await setVacationDays(c, lead, companyId, u, 30); });

  for (const n of ["Krippe", "Kindergarten", "Hort"]) await as(lead, (c) => createLocation(c, companyId, n));
  const loc = Object.fromEntries((await as(lead, (c) => listLocations(c, companyId))).map((l) => [l.name, l.id]));
  const vorlagen = [
    { name: "Frühdienst", start: "06:30", end: "14:30", breakMinutes: 30 },
    { name: "Mitteldienst", start: "09:00", end: "17:00", breakMinutes: 30 },
    { name: "Spätdienst", start: "11:30", end: "18:00", breakMinutes: 30 },
  ];
  for (const v of vorlagen) await as(lead, (c) => createTemplate(c, companyId, { ...v, locationId: null }));

  // Dienstplan: diese und nächste Woche, Montag bis Freitag, veröffentlicht
  const week = mondayOf(today);
  const plan: { who: string; v: number; place: string }[] = [
    { who: "sven", v: 0, place: "Krippe" }, { who: "lea", v: 0, place: "Kindergarten" }, { who: "mira", v: 0, place: "Kindergarten" },
    { who: "anja", v: 1, place: "Kindergarten" }, { who: "tom", v: 1, place: "Krippe" },
    { who: "jana", v: 2, place: "Hort" }, { who: "ole", v: 2, place: "Hort" },
  ];
  await as(lead, async (c) => {
    for (let w = 0; w < 14; w++) {
      const day = addDays(week, w);
      if (weekday(day) < 1 || weekday(day) > 5) continue;
      for (const p of plan) {
        const v = vorlagen[p.v];
        await createShift(c, lead, companyId, { day, start: v.start, end: v.end, breakMinutes: v.breakMinutes, userId: people[p.who], locationId: loc[p.place], title: v.name, note: "" });
      }
    }
    await setPublished(c, companyId, week, 14, true);
  });

  // Erfasste Zeiten: die letzten 10 Arbeitstage vor heute, Beginn und Ende leicht versetzt
  const past: string[] = [];
  for (let d = addDays(today, -1); past.length < 10; d = addDays(d, -1)) if (weekday(d) >= 1 && weekday(d) <= 5) past.push(d);
  await as(lead, async (c) => {
    let i = 0;
    for (const day of past) {
      for (const p of plan) {
        const v = vorlagen[p.v];
        const shift = (i++ % 5) * 4 - 6; // -6 … +10 Minuten
        const min = (t: string, add: number) => { const [h, m] = t.split(":").map(Number); const x = h * 60 + m + add; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
        await createManualEntry(c, lead, companyId, people[p.who], { day, start: min(v.start, shift), end: min(v.end, shift + 7), breakMinutes: v.breakMinutes, note: "", reason: "Demo-Daten" }, now);
      }
    }
  });

  // Abwesenheiten: ein offener Antrag (Leitung kann ihn genehmigen), ein genehmigter Urlaub, eine Krankmeldung
  const [d1, d2] = workdays(addDays(today, 3), 2);
  const [u1, u2] = workdays(addDays(today, 14), 3).filter((_, k) => k !== 1);
  await as(people.lea, (c) => createAbsence(c, people.lea, companyId, { type: "urlaub", from: d1, to: d2, note: "Familienbesuch" }));
  await as(lead, (c) => createAbsence(c, lead, companyId, { type: "urlaub", from: u1, to: u2, note: "", userId: people.ole }));
  const sick = past[0];
  await as(lead, (c) => createAbsence(c, lead, companyId, { type: "krank", from: sick, to: sick, note: "", userId: people.jana }));

  return { companyId, people };
}
