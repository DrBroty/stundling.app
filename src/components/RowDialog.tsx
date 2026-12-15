"use client";
import { useState } from "react";
import { Dialog } from "./Dialog";
import { Icon } from "./Icon";

/** Zeile in einer Einstellungsliste. Antippen öffnet einen Dialog mit dem Inhalt (z. B. ein Formular). */
export function RowDialog({ label, sub, title, danger, children }: { label: string; sub?: string; title?: string; danger?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" className={`row-btn${danger ? " danger" : ""}`} onClick={() => setOpen(true)}>
        <span className="settings-text"><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
        <span className="settings-go"><Icon name="chevron" /></span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title ?? label}>{children}</Dialog>
    </li>
  );
}
