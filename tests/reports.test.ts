import { describe, expect, it } from "bun:test";
import { hoursDecimal, safeCell, toCsv } from "../src/lib/csv";
import { Pdf } from "../src/lib/pdf";
import { entriesCsv, monthPdf, summaryCsv } from "../src/lib/reports";
import { overview } from "../src/lib/calc";
import { monthRange, zonedToUtc } from "../src/lib/time";
import type { Entry, MonthData } from "../src/lib/worktime";

const NOW = new Date("2026-12-14T12:00:00Z");
const settings = { weeklyMinutes: 2400, balanceStartMinutes: 0, startDay: "2026-11-01" };
const person = { userId: "u1", name: "Müller, Jörg", email: "joerg@x.test" };

function mkEntries(days: string[], note = ""): Entry[] {
  return days.map((d, i) => ({
    id: String(i), companyId: "c", userId: "u1", startedAt: zonedToUtc(d, "08:00")!, endedAt: zonedToUtc(d, "16:30")!,
    breakSeconds: 1800, breakStartedAt: null, note, source: i % 2 ? "manual" : "timer", deletedAt: null, offline: false, timeFlag: null,
  }));
}
function mkData(entries: Entry[], approved = false): MonthData {
  return {
    month: "2026-11", settings, entries, approval: approved ? { id: "a", approvedAt: NOW, approvedByName: "Chefin (Test)" } : null, signatures: [],
    findings: [], surcharge: { nightMin: 0, sundayMin: 0, holidayMin: 0, sundayHolidayMin: 0 },
    overview: overview({ month: monthRange("2026-11")!, entries, settings, now: NOW }),
  };
}

describe("CSV", () => {
  it("schützt vor Formeln, setzt Anführungszeichen und BOM", () => {
    expect(safeCell("=SUMME(A1)")).toBe("'=SUMME(A1)");
    expect(safeCell("+49 123")).toBe("'+49 123");
    expect(safeCell("@cmd")).toBe("'@cmd");
    expect(safeCell("-1")).toBe("'-1");
    expect(safeCell("normal")).toBe("normal");
    const csv = toCsv([["a;b", 'sagt "hi"', "zeile\nzwei"], [{ num: "-1,50" }]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain('"a;b";"sagt ""hi""";"zeile\nzwei"');
    expect(csv).toContain("\r\n-1,50\r\n"); // Zahlen bleiben Zahlen
  });
  it("Stunden mit Dezimalkomma", () => {
    expect(hoursDecimal(450).num).toBe("7,50");
    expect(hoursDecimal(-90).num).toBe("-1,50");
  });
  it("Einträge: eine Zeile je Eintrag, Notiz mit Formel wird entschärft", () => {
    const csv = entriesCsv([{ person, data: mkData(mkEntries(["2026-11-03", "2026-11-04"], "=HYPERLINK(1)"), true) }], NOW);
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Gearbeitet (Std)");
    expect(lines[1]).toBe("Müller, Jörg;joerg@x.test;03.11.2026;08:00;16:30;30;8,00;'=HYPERLINK(1);gestempelt;ja");
  });
  it("Summen: Soll, Ist, Konto je Person", () => {
    const csv = summaryCsv([{ person, data: mkData(mkEntries(["2026-11-03"])) }], "2026-11");
    const row = csv.trim().split("\r\n")[1].split(";");
    expect(row[2]).toBe("2026-11");
    expect(row[3]).toBe("168,00"); // 21 Werktage * 8 h
    expect(row[4]).toBe("8,00");
    expect(row[7]).toBe("nein");
  });
});

describe("PDF", () => {
  const text = (b: Buffer) => b.toString("latin1");
  it("ist ein gültiger Aufbau: Kopf, Tabelle der Verweise, Ende", () => {
    const pdf = new Pdf();
    pdf.title = "Test";
    pdf.text(50, 50, "Hallo (Welt) \\ Schrägstrich");
    const b = pdf.build();
    const t = text(b);
    expect(t.startsWith("%PDF-1.4")).toBe(true);
    expect(t.trimEnd().endsWith("%%EOF")).toBe(true);
    const start = Number(/startxref\n(\d+)/.exec(t)![1]);
    expect(t.slice(start, start + 4)).toBe("xref");
    // jeder Verweis zeigt auf "<n> 0 obj"
    const entries = [...t.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    entries.forEach((off, i) => expect(t.slice(off, off + 7)).toBe(`${i + 1} 0 obj`));
    expect(t).toContain("(Hallo \\(Welt\\) \\\\ Schr");
  });
  it("Monatsnachweis: Umlaute als WinAnsi, Summen, Freigabe, Unterschriftszeilen", () => {
    const b = monthPdf({ companyName: "Bäckerei Größe", person, data: mkData(mkEntries(["2026-11-03", "2026-11-04"]), true), now: NOW });
    const t = text(b);
    expect(t).toContain("M\xFCller, J\xF6rg");
    expect(t).toContain("B\xE4ckerei Gr\xF6\xDFe");
    expect(t).toContain("(Freigegeben am");
    expect(t).toContain("Chefin \\(Test\\)");
    expect(t).toContain("Unterschrift Mitarbeiter");
    expect(t).toContain("Seite 1 von 1");
    expect(t).toContain("08:00\x9616:30"); // Gedankenstrich als cp1252
  });
  it("Nicht freigegeben steht im Nachweis; viele Einträge brechen auf weitere Seiten um", () => {
    const days = Array.from({ length: 28 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const many = [...mkEntries(days), ...mkEntries(days).map((e, i) => ({ ...e, id: `x${i}`, startedAt: new Date(e.startedAt.getTime() + 3600_000 * 9), endedAt: new Date(e.endedAt!.getTime() + 3600_000 * 2) }))];
    const t = text(monthPdf({ companyName: "Firma", person, data: mkData(many), now: NOW }));
    expect(t).toContain("Noch nicht freigegeben");
    const pages = (t.match(/\/Type \/Page /g) ?? []).length;
    expect(pages).toBeGreaterThan(1);
    expect(t).toContain(`Seite ${pages} von ${pages}`);
    expect(t).toContain("Fortsetzung");
  });
  it("Unterschriften werden als Linien gezeichnet; ungültige nur als Hinweis", () => {
    const base = mkData(mkEntries(["2026-11-03"]), true);
    const sig = { role: "employee" as const, signerName: "Mia", signedAt: NOW, strokes: [[[0, 0], [100, 50], [200, 0]] as [number, number][]], valid: true };
    const lines = (t: string) => (t.match(/ l S/g) ?? []).length;
    const none = text(monthPdf({ companyName: "F", person, data: base, now: NOW }));
    const valid = text(monthPdf({ companyName: "F", person, data: { ...base, signatures: [sig] }, now: NOW }));
    const invalid = text(monthPdf({ companyName: "F", person, data: { ...base, signatures: [{ ...sig, valid: false }] }, now: NOW }));
    expect(lines(valid)).toBe(lines(none) + 2); // zwei Segmente
    expect(valid).toContain("(Mia, 14.12.2026)");
    expect(lines(invalid)).toBe(lines(none));
    expect(invalid).toContain("Ung\xFCltig");
  });
  it("unbekannte Zeichen werden zu ?, nicht zu kaputtem PDF", () => {
    const pdf = new Pdf();
    pdf.text(10, 10, "Emoji 😀 und 日本");
    const t = text(pdf.build());
    expect(t).toContain("(Emoji ? und ??)");
  });
});
