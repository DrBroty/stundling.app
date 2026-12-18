import Link from "next/link";
import { Icon } from "./Icon";

/** Monatswechsel als ein Bedienelement: ‹ Dezember 2026 ›. Die Mitte springt zum aktuellen Monat. */
export function MonthNav({ prev, next, label, current, prevLabel = "Vormonat", nextLabel = "Folgemonat" }: { prev: string; next: string; label: string; current?: string; prevLabel?: string; nextLabel?: string }) {
  return (
    <nav className="month-nav" aria-label="Monat wählen">
      <Link href={prev} aria-label={prevLabel} title={prevLabel}><Icon name="back" size={20} /></Link>
      {current ? <Link href={current} className="month-label" title="Zum aktuellen Monat"><strong>{label}</strong></Link> : <strong aria-live="polite">{label}</strong>}
      <Link href={next} aria-label={nextLabel} title={nextLabel}><Icon name="chevron" size={20} /></Link>
    </nav>
  );
}
