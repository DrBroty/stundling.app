import type { Stroke } from "@/lib/signature";

/** Zeigt eine gespeicherte Unterschrift. Sie zeichnet sich beim Laden selbst (reines CSS, ohne Skript). */
export function SignatureView({ strokes, label }: { strokes: Stroke[]; label: string }) {
  return (
    <div className="sig-box">
      <svg className="sig-svg" viewBox="0 0 600 200" role="img" aria-label={label}>
        {strokes.map((s, i) => (
          <path
            key={i} pathLength={1}
            d={s.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join(" ")}
            style={{ animationDelay: `${i * 0.35}s` }}
          />
        ))}
      </svg>
    </div>
  );
}
