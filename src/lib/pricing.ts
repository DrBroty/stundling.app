/** Tarif: Plätze = Mitglieder einer Firma. Beträge in Cent, netto, pro Monat. */
export const PER_SEAT_CENTS = 200;
export const TIERS: { from: number; to: number | null; fixedCents: number }[] = [
  { from: 50, to: 149, fixedCents: 9900 },
  { from: 150, to: 299, fixedCents: 19900 },
  { from: 300, to: null, fixedCents: 34900 },
];
export const TRIAL_DAYS = 30;
/** Nach Ende der Testphase bzw. einer Kündigung noch nutzbar, mit Hinweis */
export const GRACE_DAYS = 7;

export function priceCents(seats: number): number {
  const n = Math.max(1, Math.floor(seats));
  const tier = TIERS.find((t) => n >= t.from && (t.to === null || n <= t.to));
  return tier ? tier.fixedCents : n * PER_SEAT_CENTS;
}

/** Jahreszahlung: 2 Monate gratis */
export const yearlyCents = (seats: number) => priceCents(seats) * 10;

export const euro = (cents: number) => `${(cents / 100).toLocaleString("de-DE", { minimumFractionDigits: cents % 100 ? 2 : 0 })} €`;
