/** CSV für Excel (Deutschland): Semikolon, Dezimalkomma, UTF-8 mit BOM, CRLF. */

/** Schützt vor Formel-Einschleusung: Zellen, die mit = + - @ oder Tab/CR beginnen, bekommen ein ' davor. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

function quote(v: string): string {
  return /[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Text-Zellen werden geschützt, Zahlen (schon formatiert) nicht: ein Vorzeichen ist hier kein Angriff. */
export type Cell = string | { num: string };

export function toCsv(rows: Cell[][]): string {
  const body = rows
    .map((r) => r.map((c) => (typeof c === "string" ? quote(safeCell(c)) : c.num)).join(";"))
    .join("\r\n");
  return `﻿${body}\r\n`;
}

/** 7,50 aus Minuten (Stunden als Dezimalzahl, wie Lohnprogramme es wollen) */
export function hoursDecimal(min: number): { num: string } {
  return { num: (min / 60).toFixed(2).replace(".", ",") };
}

export const intCell = (n: number): { num: string } => ({ num: String(Math.round(n)) });
