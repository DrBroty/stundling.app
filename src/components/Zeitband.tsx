import { WEEKDAY_SHORT, weekday } from "@/lib/time";

/** Ein Abschnitt Arbeitszeit auf der Achse, in Minuten seit 0 Uhr (Berliner Zeit). */
export type BandSeg = { from: number; to: number; live?: boolean };
export type BandDay = { day: string; today: boolean; segs: BandSeg[]; label: string };

const START = 5 * 60; // Achse von 5 bis 21 Uhr
const END = 21 * 60;
const pct = (m: number) => Math.min(100, Math.max(0, ((m - START) / (END - START)) * 100));
const TICKS = [6, 8, 10, 12, 14, 16, 18, 20];

/**
 * Zeitband: die Woche als Achse von 5 bis 21 Uhr, je Tag eine Zeile.
 * Gearbeitete Zeit ist ein Balken, laufende Zeit gelb, „jetzt“ eine gelbe Linie.
 * Die Zahlen stehen daneben, der Balken ist nur Bild (aria-hidden).
 */
export function Zeitband({ days, nowMin }: { days: BandDay[]; nowMin: number }) {
  return (
    <div className="zb">
      <div className="zb-axis" aria-hidden="true">
        <span />
        <div className="zb-ticks">{TICKS.map((h) => <span key={h} style={{ left: `${pct(h * 60)}%` }}>{h}</span>)}</div>
        <span />
      </div>
      {days.map((d) => (
        <div key={d.day} className={`zb-row${d.today ? " today" : ""}${weekday(d.day) % 6 === 0 ? " we" : ""}`}>
          <span className="zb-day">{WEEKDAY_SHORT[weekday(d.day)]} <span className="zb-nr">{Number(d.day.slice(8))}.</span></span>
          <div className="zb-track" aria-hidden="true">
            {d.segs.map((s, i) => (
              <i key={i} className={s.live ? "live" : undefined} style={{ left: `${pct(s.from)}%`, width: `${Math.max(0.6, pct(s.to) - pct(s.from))}%` }} />
            ))}
            {d.today && nowMin >= START && nowMin <= END && <b className="zb-now" style={{ left: `${pct(nowMin)}%` }} />}
          </div>
          <span className="zb-sum">{d.label}</span>
        </div>
      ))}
    </div>
  );
}
