import Link from "next/link";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships, listMembers } from "@/lib/service";
import { loadMonth } from "@/lib/worktime";
import { euro, getRules, grossCents, listPay, minijobMonthLimitCents } from "@/lib/pay";
import { listShifts, shiftMinutes } from "@/lib/plan";
import { fmtMinutes, localDay, MONTH_NAMES, monthRange, shiftMonth } from "@/lib/time";
import { TeamBoard, type TeamGroup, type TeamRow } from "@/components/TeamBoard";
import { TeamTabs } from "@/components/TeamTabs";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

const FULL_TIME_MIN = 35 * 60;

export default async function TeamUebersicht({ searchParams }: { searchParams: Promise<{ firma?: string; monat?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  const month = sp.monat && monthRange(sp.monat) ? sp.monat : localDay(now).slice(0, 7);
  const range = monthRange(month)!;

  const data = await asUser(getPool(), user.id, async (c) => {
    const ms = await getMemberships(c, user.id);
    const current = ms.find((m) => m.companyId === sp.firma) ?? ms[0];
    if (!current || !canSeeMembers(current.role)) return null;
    const cid = current.companyId;
    const members = await listMembers(c, cid);
    const [pays, rules, shifts] = await Promise.all([listPay(c, cid), getRules(c, cid), listShifts(c, cid, range.first, range.count)]);
    const rows = [];
    for (const m of members) {
      const d = await loadMonth(c, cid, m.userId, month, now);
      const pay = pays.get(m.userId) ?? { hourlyCents: 0, minijob: false };
      const gross = d ? grossCents(d.overview.istMin, d.surcharge, pay, rules).total : 0;
      const plan = shifts.filter((s) => s.userId === m.userId).reduce((a, s) => a + shiftMinutes(s), 0);
      rows.push({ m, d, pay, gross, plan });
    }
    return { current, rows };
  });
  if (!data) return <div className="card"><p>Nur für Inhaber und Leitung. <Link href="/app">Zur Übersicht</Link></p></div>;
  const { current, rows } = data;
  const cid = current.companyId;
  const year = Number(month.slice(0, 4));
  const limit = minijobMonthLimitCents(year);
  const [y, mm] = month.split("-").map(Number);
  const q = (m: string) => `/app/team?firma=${cid}&monat=${m}`;
  const isNow = month === localDay(now).slice(0, 7);

  const groups = new Map<string, { rows: TeamRow[]; gross: number }>();
  for (const { m, d, pay, gross, plan } of rows) {
    if (!d) continue;
    const weekly = d.settings.weeklyMinutes;
    const g = pay.minijob ? "Minijob" : weekly >= FULL_TIME_MIN ? "Vollzeit" : "Teilzeit";
    const ist = d.overview.istMin, soll = d.overview.sollMin;
    const verstoss = d.findings.filter((f) => f.severity === "verstoss").length;
    let row: TeamRow;
    if (pay.minijob) {
      const planGross = pay.hourlyCents ? Math.round((plan / 60) * pay.hourlyCents) : 0;
      const free = Math.max(0, limit - gross - Math.max(0, planGross - gross));
      row = {
        userId: m.userId, name: m.name, role: m.role, href: `/app/mitarbeiter/${m.userId}?firma=${cid}`, flag: verstoss ? `${verstoss} Verstoß Arbeitszeitgesetz` : undefined,
        istPct: Math.min(100, (gross / limit) * 100), planPct: Math.min(100 - Math.min(100, (gross / limit) * 100), (Math.max(0, planGross - gross) / limit) * 100), markPct: 100,
        left: `${euro(gross)} von ${euro(limit)} · ${fmtMinutes(ist)}`, right: pay.hourlyCents ? `mit Plan noch ${euro(free)} frei` : "kein Stundenlohn", amount: euro(gross),
      };
    } else {
      const scale = Math.max(soll, ist + Math.max(0, plan - ist), 1);
      row = {
        userId: m.userId, name: m.name, role: m.role, href: `/app/mitarbeiter/${m.userId}?firma=${cid}`, flag: verstoss ? `${verstoss} Verstoß Arbeitszeitgesetz` : undefined,
        istPct: Math.min(100, (ist / scale) * 100), planPct: Math.min(100 - Math.min(100, (ist / scale) * 100), (Math.max(0, plan - ist) / scale) * 100), markPct: Math.min(100, (soll / scale) * 100),
        left: `${fmtMinutes(ist)} von ${fmtMinutes(soll)}`, right: `mit Plan ${fmtMinutes(Math.max(ist, plan))}`, amount: pay.hourlyCents ? euro(gross) : "–",
      };
    }
    const g0 = groups.get(g) ?? { rows: [], gross: 0 };
    g0.rows.push(row); g0.gross += gross; groups.set(g, g0);
  }
  const ordered: TeamGroup[] = ["Vollzeit", "Teilzeit", "Minijob"].filter((k) => groups.has(k)).map((k) => ({ title: k, rows: groups.get(k)!.rows, total: euro(groups.get(k)!.gross) }));

  const totalGross = rows.reduce((a, r) => a + r.gross, 0);
  const totalIst = rows.reduce((a, r) => a + (r.d?.overview.istMin ?? 0), 0);
  const overMini = rows.filter((r) => r.pay.minijob && r.gross > limit).length;
  const violations = rows.reduce((a, r) => a + (r.d?.findings.filter((f) => f.severity === "verstoss").length ?? 0), 0);
  const cards: [string, string, string][] = [
    [euro(totalGross), isNow ? `Lohn ${MONTH_NAMES[mm - 1]} bis heute` : `Lohn ${MONTH_NAMES[mm - 1]}`, ""],
    [fmtMinutes(totalIst), isNow ? "Stunden bis heute" : "Stunden", ""],
    [String(overMini), "Minijob über der Monatsgrenze", overMini ? "warn" : ""],
    [String(violations), "Hinweise Arbeitszeitgesetz", violations ? "warn" : ""],
  ];

  return (
    <>
      <h1>Team</h1>
      <TeamTabs active="team" companyId={cid} month={month} />
      <TeamBoard
        groups={ordered}
        toolbar={
          <>
            <fieldset className="seg" aria-label="Monat wählen">
              <Link href={q(shiftMonth(month, -1))} aria-label="Vormonat">‹</Link>
              <Link href={q(localDay(now).slice(0, 7))} className="seg-label">{MONTH_NAMES[mm - 1]} {y}</Link>
              <Link href={q(shiftMonth(month, 1))} aria-label="Folgemonat">›</Link>
            </fieldset>
            <div className="plan-actions">
              <Link className="btn small" href={`/app/abwesenheit/team?firma=${cid}`}>Urlaub</Link>
              <Link className="btn small" href={`/app/zeit/protokoll?firma=${cid}`}>Arbeitszeit prüfen</Link>
              <Link className="btn small" href={`/app/mitarbeiter?firma=${cid}`}>Stammdaten</Link>
              <Link className="btn primary small" href={`/app/firma?firma=${cid}&ansicht=team`}>+ Mitarbeiter</Link>
            </div>
          </>
        }
      />
      <ul className="stat-cards" aria-label="Kennzahlen">
        {cards.map(([v, l, tone]) => <li key={l} className={tone}><strong>{v}</strong><span>{l}</span></li>)}
      </ul>
      <p className="muted hint">Schraffiert = geplante Schichten, Strich = Soll bzw. Minijob-Grenze ({euro(limit)}). Lohn ist eine Schätzung ohne Arbeitgeberanteile.</p>
    </>
  );
}
