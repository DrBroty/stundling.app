import Link from "next/link";

/** Unterreiter der Zeiterfassung. Leitung sieht zusätzlich Freigabe und Protokoll. Der Dienstplan hat eigene Reiter. */
export function ZeitNav({ active, companyId, lead }: { active: "plan" | "stempeln" | "monat" | "freigabe" | "protokoll" | "team" | "kosten"; companyId: string; lead?: boolean }) {
  if (active === "plan") return null; // Dienstplan steht in der Hauptnavigation
  const q = `?firma=${companyId}`;
  return (
    <nav className="seg seg-tabs" aria-label="Zeiterfassung">
      <Link href={`/app/zeit${q}`} aria-current={active === "stempeln" ? "page" : undefined}>Stempeln</Link>
      <Link href={`/app/zeit/monat${q}`} aria-current={active === "monat" ? "page" : undefined}>Monat</Link>
      {lead && <Link href={`/app/zeit/team${q}`} aria-current={active === "freigabe" ? "page" : undefined}>Freigabe</Link>}
      {lead && <Link href={`/app/zeit/protokoll${q}`} aria-current={active === "protokoll" ? "page" : undefined}>Protokoll</Link>}
    </nav>
  );
}
