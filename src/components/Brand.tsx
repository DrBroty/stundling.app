import Link from "next/link";

/** Bildmarke (drei Balken mit Haken, wie public/icon.svg) und Wortmarke. Inline, damit sie Farbe und Dunkelmodus erbt. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="brand-mark" viewBox="0 0 512 512" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="5" y="5" width="502" height="502" rx="115" className="bm-bg" />
      <rect x="108" y="130" width="200" height="56" rx="28" className="bm-ink" />
      <rect x="168" y="228" width="236" height="56" rx="28" className="bm-ink" fillOpacity=".85" />
      <rect x="108" y="326" width="150" height="56" rx="28" className="bm-ink" fillOpacity=".5" />
      <circle cx="352" cy="354" r="36" className="bm-ink" />
      <path d="M335 354l13 13 24-28" fill="none" className="bm-check" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ href, small, label = "Stundling, zur Startseite" }: { href: string; small?: boolean; label?: string }) {
  return (
    <Link href={href} className={`brand${small ? " brand-s" : ""}`} aria-label={label}>
      <BrandMark size={small ? 24 : 30} />
      <span>Stundling</span>
    </Link>
  );
}
