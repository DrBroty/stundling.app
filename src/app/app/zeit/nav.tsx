import Link from "next/link";

export function ZeitNav({ active, companyId, lead }: { active: "plan" | "stempeln" | "monat" | "team" | "kosten"; companyId: string; lead?: boolean }) {
  const q = `?firma=${companyId}`;
  return (
    <nav className="row tabs" aria-label="Zeiterfassung und Dienstplan">
      <Link className="btn" href="/app">Übersicht</Link>
      <Link className="btn" href={`/app/plan${q}`} aria-current={active === "plan"}>Dienstplan</Link>
      <Link className="btn" href={`/app/zeit${q}`} aria-current={active === "stempeln"}>Stempeln</Link>
      <Link className="btn" href={`/app/zeit/monat${q}`} aria-current={active === "monat"}>Monat</Link>
      {lead && <Link className="btn" href={`/app/zeit/team${q}`} aria-current={active === "team"}>Team</Link>}
      {lead && <Link className="btn" href={`/app/zeit/kosten${q}`} aria-current={active === "kosten"}>Kosten</Link>}
    </nav>
  );
}
