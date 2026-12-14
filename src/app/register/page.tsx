import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "../actions";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Firma anlegen" };

export default async function Register() {
  if (await currentUser()) redirect("/app");
  return (
    <AuthShell title="Firma anlegen" lead="In einer Minute startklar. Ihr Team laden Sie danach ein.">
      <ActionForm action={registerAction} submit="Konto erstellen">
        <label htmlFor="companyName">Name der Firma</label>
        <input id="companyName" name="companyName" autoComplete="organization" required maxLength={120} />
        <label htmlFor="name">Ihr Name</label>
        <input id="name" name="name" autoComplete="name" required maxLength={100} />
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
        <label htmlFor="password">Passwort (mind. 10 Zeichen)</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </ActionForm>
      <p className="muted hint">Mit der Anmeldung stimmen Sie der <Link href="/datenschutz">Datenschutzerklärung</Link> zu. Passkey können Sie danach hinzufügen.</p>
      <p className="muted small-links"><span>Schon ein Konto? <Link href="/login">Anmelden</Link></span></p>
    </AuthShell>
  );
}
