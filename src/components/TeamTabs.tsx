import Link from "next/link";

/** Reiter der Team-Seiten: Übersicht, Kosten (Monatsabrechnung), Freigabe (Monatsfreigabe). */
export function TeamTabs({ active, companyId, month }: { active: "team" | "kosten" | "freigabe"; companyId: string; month: string }) {
  const q = `?firma=${companyId}&monat=${month}`;
  return (
    <fieldset className="seg seg-tabs" aria-label="Team Bereiche">
      <Link href={`/app/team${q}`} aria-current={active === "team"}>Team</Link>
      <Link href={`/app/zeit/kosten${q}`} aria-current={active === "kosten"}>Kosten</Link>
      <Link href={`/app/zeit/team${q}`} aria-current={active === "freigabe"}>Freigabe</Link>
    </fieldset>
  );
}
