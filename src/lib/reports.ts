import { A4, Pdf, wrapText } from "./pdf";
import { hoursDecimal, intCell, toCsv, type Cell } from "./csv";
import { netSeconds } from "./calc";
import type { MonthData } from "./worktime";
import { fmtDay, fmtMinutes, fmtTime, localDay, MONTH_NAMES, WEEKDAY_SHORT, weekday } from "./time";

export type Person = { userId: string; name: string; email: string };
export type PersonMonth = { person: Person; data: MonthData };

const monthLabel = (m: string) => `${MONTH_NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** Alle Einträge als Liste (Lohn-Vorarbeit). Eine Zeile je Eintrag. */
export function entriesCsv(items: PersonMonth[], now = new Date()): string {
  const rows: Cell[][] = [["Name", "E-Mail", "Datum", "Beginn", "Ende", "Pause (Min)", "Gearbeitet (Std)", "Notiz", "Art", "Freigegeben"]];
  for (const { person, data } of items) {
    for (const e of data.entries) {
      rows.push([
        person.name, person.email, fmtDay(localDay(e.startedAt)), fmtTime(e.startedAt), e.endedAt ? fmtTime(e.endedAt) : "läuft",
        intCell(e.breakSeconds / 60),
        hoursDecimal(netSeconds(e, now) / 60), e.note, e.source === "manual" ? "nachgetragen" : "gestempelt", data.approval ? "ja" : "nein",
      ]);
    }
  }
  return toCsv(rows);
}

/** Eine Zeile je Person: Soll, Ist, Differenz, Überstundenkonto. */
export function summaryCsv(items: PersonMonth[], month: string): string {
  const rows: Cell[][] = [["Name", "E-Mail", "Monat", "Soll (Std)", "Ist (Std)", "Differenz (Std)", "Überstundenkonto (Std)", "Freigegeben", "Nacht (Std)", "Sonntag (Std)", "Feiertag (Std)", "ArbZG-Verstöße"]];
  for (const { person, data } of items) {
    const o = data.overview;
    rows.push([person.name, person.email, month, hoursDecimal(o.sollMin), hoursDecimal(o.istMin), hoursDecimal(o.diffMin), hoursDecimal(o.balanceMin), data.approval ? "ja" : "nein",
      hoursDecimal(data.surcharge.nightMin), hoursDecimal(data.surcharge.sundayMin), hoursDecimal(data.surcharge.holidayMin),
      { num: String(data.findings.filter((f) => f.severity === "verstoss").length) }]);
  }
  return toCsv(rows);
}

const dt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });

/** Monatsnachweis als PDF mit Tabelle, Summen und Unterschriftenzeilen. */
export function monthPdf(opts: { companyName: string; person: Person; data: MonthData; now?: Date }): Buffer {
  const { companyName, person, data } = opts;
  const now = opts.now ?? new Date();
  const o = data.overview;
  const pdf = new Pdf();
  pdf.title = `Monatsnachweis ${monthLabel(data.month)} ${person.name}`;
  const L = 50, R = A4.w - 50, ROW = 14, BOTTOM = 770;
  const X = { day: L, times: L + 62, ist: R - 95, soll: R - 40 };

  const header = (first: boolean) => {
    let y = 60;
    if (first) {
      pdf.text(L, y, "Monatsnachweis Arbeitszeit", 18, true);
      y += 22;
      for (const l of wrapText(`${person.name} · ${monthLabel(data.month)}`, 12, R - L, true)) { pdf.text(L, y, l, 12, true); y += 16; }
      for (const l of wrapText(companyName, 10, R - L)) { pdf.text(L, y, l, 10); y += 13; }
      y += 11;
    } else {
      pdf.text(L, y, wrapText(`${person.name} · ${monthLabel(data.month)} (Fortsetzung)`, 10, R - L, true)[0], 10, true);
      y += 20;
    }
    pdf.text(X.day, y, "Tag", 9, true);
    pdf.text(X.times, y, "Zeiten", 9, true);
    pdf.text(X.ist, y, "Ist", 9, true);
    pdf.text(X.soll, y, "Soll", 9, true);
    pdf.line(L, y + 4, R, y + 4);
    return y + ROW + 2;
  };

  let y = header(true);
  const need = (rows: number) => {
    if (y + rows * ROW > BOTTOM) { pdf.addPage(); y = header(false); }
  };

  const byDay = new Map<string, typeof data.entries>();
  for (const e of data.entries) {
    const d = localDay(e.startedAt);
    byDay.set(d, [...(byDay.get(d) ?? []), e]);
  }
  for (const d of o.days) {
    const es = byDay.get(d.day) ?? [];
    const wd = weekday(d.day);
    const workday = wd >= 1 && wd <= 5;
    if (!es.length && !d.sollMin && !(d.label && workday)) continue; // leere Wochenenden und Tage ohne Soll weglassen
    const lines = es.flatMap((e) => wrapText(
      `${fmtTime(e.startedAt)}–${e.endedAt ? fmtTime(e.endedAt) : "läuft"}`
        + (e.breakSeconds ? `, Pause ${Math.round(e.breakSeconds / 60)} min` : "")
        + (e.source === "manual" ? ", nachgetragen" : "")
        + (e.note ? ` · ${e.note}` : ""), 9, X.ist - X.times - 10));
    if (d.label) lines.push(d.label);
    if (!lines.length) lines.push("–");
    need(Math.min(lines.length, 12)); // Tag möglichst zusammenhalten, sehr lange Tage laufen auf der nächsten Seite weiter
    pdf.text(X.day, y, `${WEEKDAY_SHORT[wd]} ${d.day.slice(8)}.${d.day.slice(5, 7)}.`, 9);
    pdf.text(X.ist, y, d.istMin ? fmtMinutes(d.istMin) : "", 9);
    pdf.text(X.soll, y, d.sollMin ? fmtMinutes(d.sollMin) : "", 9);
    for (const l of lines) { need(1); pdf.text(X.times, y, l, 9); y += ROW; }
  }

  need(10);
  pdf.line(L, y - 4, R, y - 4);
  y += 10;
  const sum = (label: string, value: string, bold = false) => { pdf.text(L, y, label, 10, bold); pdf.text(L + 170, y, value, 10, bold); y += ROW + 2; };
  sum("Ist", fmtMinutes(o.istMin));
  sum("Soll", fmtMinutes(o.sollMin));
  sum("Differenz", fmtMinutes(o.diffMin, true));
  sum("Überstundenkonto", fmtMinutes(o.balanceMin, true), true);
  pdf.text(L, y, `Soll: ${fmtMinutes(data.weeklyMinutes)} pro Woche, Montag bis Freitag. An Feiertagen und bei Urlaub, Krankheit oder Sonderurlaub entfällt es.`, 8);
  const prep = o.days.reduce((a, d) => a + (d.prepMin ?? 0), 0);
  if (prep) { y += 11; pdf.text(L, y, `Im Ist enthalten: ${fmtMinutes(prep)} Verfügungszeit (nicht gestempelt).`, 8); }
  y += ROW + 10;

  need(12);
  if (data.approval) {
    pdf.text(L, y, `Freigegeben am ${dt.format(data.approval.approvedAt)}${data.approval.approvedByName ? ` von ${data.approval.approvedByName}` : ""}`, 10, true);
  } else {
    pdf.text(L, y, "Noch nicht freigegeben", 10, true);
  }
  y += 70;
  const slot = (x: number, role: "employee" | "lead", label: string) => {
    pdf.line(x, y, x + 200, y);
    pdf.text(x, y + 12, label, 8);
    const sig = data.signatures.find((s) => s.role === role);
    if (!sig) return;
    if (!sig.valid) {
      pdf.text(x, y - 8, "Ungültig: Zeiten oder Soll wurden nach der Unterschrift geändert", 7);
      return;
    }
    const k = 0.22; // Zeichenfläche 600x200 → 132x44 pt
    for (const stroke of sig.strokes) {
      for (let i = 1; i < stroke.length; i++) {
        pdf.line(x + 6 + stroke[i - 1][0] * k, y - 48 + stroke[i - 1][1] * k, x + 6 + stroke[i][0] * k, y - 48 + stroke[i][1] * k, 1.2);
      }
    }
    wrapText(`${sig.signerName ?? "Unterschrift"}, ${fmtDay(localDay(sig.signedAt))}`, 8, 200).forEach((l, i) => pdf.text(x, y + 22 + i * 10, l, 8));
  };
  slot(L, "employee", "Datum, Unterschrift Mitarbeiter");
  slot(R - 200, "lead", "Datum, Unterschrift Leitung");

  const total = pdf.pageCount;
  for (let i = 0; i < total; i++) {
    pdf.textOnPage(i, L, 810, `Erstellt am ${dt.format(now)} mit Stundling`, 8);
    pdf.textOnPage(i, R - 50, 810, `Seite ${i + 1} von ${total}`, 8);
  }
  return pdf.build();
}
