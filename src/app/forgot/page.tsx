import Link from "next/link";
import { forgotAction } from "../actions";
import { AuthShell } from "@/components/AuthShell";
import { ActionForm } from "@/components/ActionForm";

export const metadata = { title: "Passwort vergessen" };

export default function Forgot() {
  return (
    <AuthShell title="Passwort vergessen" lead="Wir senden Ihnen einen Link zum Zurücksetzen.">
      <ActionForm action={forgotAction} submit="Link anfordern">
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
      </ActionForm>
      <p className="muted small-links"><Link href="/login">Zurück zur Anmeldung</Link></p>
    </AuthShell>
  );
}
