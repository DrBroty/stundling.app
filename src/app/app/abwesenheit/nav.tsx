import Link from "next/link";

export function AbsenceNav({ active, companyId }: { active: "meine" | "team"; companyId: string }) {
  const q = `?firma=${companyId}`;
  return (
    <nav className="seg seg-tabs" aria-label="Urlaub und Abwesenheit">
      <Link href={`/app/abwesenheit${q}`} aria-current={active === "meine" ? "page" : undefined}>Meine Abwesenheit</Link>
      <Link href={`/app/abwesenheit/team${q}`} aria-current={active === "team" ? "page" : undefined}>Teamkalender</Link>
    </nav>
  );
}
