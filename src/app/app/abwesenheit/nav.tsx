import Link from "next/link";

export function AbsenceNav({ active, companyId }: { active: "meine" | "team"; companyId: string }) {
  const q = `?firma=${companyId}`;
  return (
    <nav className="row tabs" aria-label="Urlaub und Abwesenheit">
      <Link className="btn" href={`/app/abwesenheit${q}`} aria-current={active === "meine"}>Meine Abwesenheit</Link>
      <Link className="btn" href={`/app/abwesenheit/team${q}`} aria-current={active === "team"}>Teamkalender</Link>
    </nav>
  );
}
