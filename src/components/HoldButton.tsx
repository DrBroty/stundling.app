"use client";
import { useEffect, useId, useRef, useState } from "react";

const HOLD_MS = 900;

/**
 * Knopf für riskante Aktionen: Gedrückt halten (Maus, Finger, Leertaste oder Enter), bis er sich füllt.
 * Loslassen vorher bricht ab. Danach wird das Formular abgeschickt. Ein einfacher Klick tut nichts.
 */
export function HoldButton({ label, disabled, pendingLabel }: { label: string; disabled?: boolean; pendingLabel?: string }) {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const hintId = useId();

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (disabled || timer.current) return;
    setHint(false);
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      ref.current?.form?.requestSubmit();
    }, HOLD_MS);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`hold danger${holding ? " holding" : ""}`}
        disabled={disabled}
        aria-describedby={hintId}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); start(); }}
        onPointerUp={() => { if (timer.current) setHint(true); stop(); }}
        onPointerCancel={stop}
        onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } }}
        onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") { if (timer.current) setHint(true); stop(); } }}
        onBlur={stop}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="hold-fill" aria-hidden="true" />
        <span className="hold-label">{disabled ? (pendingLabel ?? "Bitte warten …") : label}</span>
      </button>
      <p id={hintId} className={hint ? "error hint" : "muted hint"} aria-live="polite">
        {hint ? "Zu kurz. Bitte gedrückt halten." : "Zum Bestätigen gedrückt halten."}
      </p>
    </>
  );
}
