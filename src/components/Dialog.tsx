"use client";
import { useEffect, useId, useRef } from "react";
import { Icon } from "./Icon";

/**
 * Einheitlicher Dialog (natives <dialog>): Esc und Klick daneben schließen, Fokus bleibt im Dialog.
 * `sheet`: am Handy als Blatt von unten (Daumenreichweite), ab Tablet mittig.
 */
export function Dialog({ open, onClose, title, children, sheet }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; sheet?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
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
      className={`dialog${sheet ? " dialog-sheet" : ""}`}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      {open && (
        <div className="dialog-body">
          <div className="dialog-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="small ghost icon-btn" onClick={onClose} aria-label="Schließen" title="Schließen"><Icon name="plus" className="rot45" size={20} /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
