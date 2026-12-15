import type { Pool, PoolClient } from "pg";
import type { MonthData } from "./worktime";
import type { Member } from "./service";
import { toCsv, hoursDecimal, type Cell } from "./csv";
import { getRules, grossCents, listPay, minijobMonthLimitCents, minijobYearLimitCents, type MemberPay } from "./pay";

type Db = Pool | PoolClient;
type Loader = (c: Db, companyId: string, userId: string, month: string, now: Date) => Promise<MonthData | null>;

export type CostRow = {
  person: Member; istMin: number; pay: MemberPay; gross: { base: number; extra: number; total: number };
  monthOver: boolean;
  /** Minijob: Verdienst seit Januar bis einschließlich dieses Monats, sonst null */
  yearCents: number | null; yearOver: boolean; yearNear: boolean;
};

/** Personalkosten eines Monats je Person. Bei Minijobs zusätzlich die Jahresgrenze (seit Januar). */
export async function costRows(c: Db, companyId: string, members: Member[], month: string, now: Date, load: Loader): Promise<CostRow[]> {
  const pays = await listPay(c, companyId);
  const rules = await getRules(c, companyId);
  const year = Number(month.slice(0, 4));
  const out: CostRow[] = [];
  for (const m of members) {
    const pay = pays.get(m.userId) ?? { hourlyCents: 0, minijob: false };
    const d = await load(c, companyId, m.userId, month, now);
    const gross = d ? grossCents(d.overview.istMin, d.surcharge, pay, rules) : { base: 0, extra: 0, total: 0 };
    let yearCents: number | null = null;
    if (pay.minijob && d) {
      yearCents = 0;
      for (let mo = 1; mo <= Number(month.slice(5)); mo++) {
        const key = `${year}-${String(mo).padStart(2, "0")}`;
        const x = key === month ? d : await load(c, companyId, m.userId, key, now);
        if (x) yearCents += grossCents(x.overview.istMin, x.surcharge, pay, rules).total;
      }
    }
    const limit = minijobYearLimitCents(year);
    out.push({
      person: m, istMin: d?.overview.istMin ?? 0, pay, gross,
      monthOver: pay.minijob && gross.total > minijobMonthLimitCents(year),
      yearCents, yearOver: yearCents !== null && yearCents > limit, yearNear: yearCents !== null && yearCents > limit * 0.9,
    });
  }
  return out;
}

const money = (cents: number): Cell => ({ num: (cents / 100).toFixed(2).replace(".", ",") });

/** Eine Zeile je Person (Lohn-Vorarbeit): Stunden, Stundenlohn, Grundlohn, Zuschläge, Brutto. */
export function costsCsv(rows: CostRow[], month: string): string {
  const out: Cell[][] = [["Name", "E-Mail", "Monat", "Ist (Std)", "Stundenlohn (EUR)", "Grundlohn (EUR)", "Zuschläge (EUR)", "Brutto (EUR)", "Minijob", "Verdienst seit Januar (EUR)"]];
  for (const r of rows) {
    out.push([r.person.name, r.person.email, month, hoursDecimal(r.istMin), money(r.pay.hourlyCents), money(r.gross.base), money(r.gross.extra), money(r.gross.total),
      r.pay.minijob ? "ja" : "nein", r.yearCents === null ? "" : money(r.yearCents)]);
  }
  return toCsv(out);
}
