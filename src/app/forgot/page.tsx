import Link from "next/link";
import { forgotAction } from "../actions";
import { ActionForm } from "@/components/ActionForm";

export const metadata = { title: "Passwort vergessen" };

export default function Forgot() {
  return (
    <div className="narrow">
      <div className="card">
        <h1>Passwort vergessen</h1>
        <ActionForm action={forgotAction} submit="Link anfordern">
          <label htmlFor="email">E-Mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </ActionForm>
      </div>
      <p className="muted"><Link href="/login">Zurück zur Anmeldung</Link></p>
    </div>
  );
}
