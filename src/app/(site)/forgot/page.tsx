import Link from "next/link";
import { forgotAction } from "@/app/actions";
import { AuthShell } from "@/components/AuthShell";
import { ActionForm } from "@/components/ActionForm";

export const metadata = { title: "Passwort vergessen", robots: { index: false } };

export default function Forgot() {
  return (
    <AuthShell title="Passwort vergessen" lead="Wir senden Ihnen einen Link zum Zurücksetzen.">
      <ActionForm action={forgotAction} submit="Link anfordern">
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
      </ActionForm>
      <p className="small-links"><Link href="/login">Zurück zur Anmeldung</Link></p>
    </AuthShell>
  );
}
