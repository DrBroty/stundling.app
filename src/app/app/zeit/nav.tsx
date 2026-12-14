import Link from "next/link";

export function ZeitNav({ active, companyId }: { active: "stempeln" | "monat"; companyId: string }) {
  const q = `?firma=${companyId}`;
  return (
    <nav className="row tabs" aria-label="Zeiterfassung">
      <Link className="btn" href="/app">Übersicht</Link>
      <Link className="btn" href={`/app/zeit${q}`} aria-current={active === "stempeln"}>Stempeln</Link>
      <Link className="btn" href={`/app/zeit/monat${q}`} aria-current={active === "monat"}>Monat</Link>
    </nav>
  );
}
