"use client";
import { useEffect, useRef } from "react";

/** Einheitlicher Dialog (natives <dialog>): Esc und Klick daneben schließen, Fokus bleibt im Dialog. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // Klick auf den abgedunkelten Rand schließt (nativer Listener, das Element selbst ist nicht interaktiv)
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const h = (e: MouseEvent) => { if (e.target === d) onClose(); };
    d.addEventListener("click", h);
    return () => d.removeEventListener("click", h);
  }, [onClose]);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onClose={onClose}
    >
      {open && (
        <div className="dialog-body">
          <div className="row between">
            <h2 style={{ margin: 0 }}>{title}</h2>
            <button type="button" className="small" onClick={onClose}>Schließen</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
