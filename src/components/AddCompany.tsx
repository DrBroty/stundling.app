"use client";
import { useState } from "react";
import { createCompanyAction } from "@/app/firma-actions";
import { ActionForm } from "./ActionForm";
import { Dialog } from "./Dialog";

/** Letzter Eintrag der Firmenliste: leeres Feld mit + , Klick öffnet den Dialog zum Anlegen. */
export function AddCompany() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="add-tile" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span> Weitere Firma anlegen
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Firma anlegen">
        <ActionForm action={createCompanyAction} submit="Firma anlegen">
          <label htmlFor="newcompany">Firmenname</label>
          <input id="newcompany" name="name" maxLength={120} required />
        </ActionForm>
      </Dialog>
    </>
  );
}
