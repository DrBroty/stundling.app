import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AuthShell } from "@/components/AuthShell";
import { currentUser } from "@/lib/session";
import { TRIAL_DAYS } from "@/lib/pricing";

export const metadata = { title: "Firma anlegen", description: `Stundling ${TRIAL_DAYS} Tage kostenlos testen: Firma anlegen, Team einladen, loslegen. Keine Zahlungsdaten nötig.`, alternates: { canonical: "/register" } };

export default async function Register() {
  if (await currentUser()) redirect("/app");
  return (
    <AuthShell title="Firma anlegen" lead={`In einer Minute startklar. ${TRIAL_DAYS} Tage kostenlos, ohne Zahlungsdaten. Ihr Team laden Sie danach per Link ein.`}>
      <ActionForm action={registerAction} submit="Konto erstellen">
        <label htmlFor="companyName">Name der Firma</label>
        <input id="companyName" name="companyName" autoComplete="organization" required maxLength={120} />
        <label htmlFor="name">Ihr Name</label>
        <input id="name" name="name" autoComplete="name" required maxLength={100} />
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
        <label htmlFor="password">Passwort</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required aria-describedby="pw-hint" />
        <p id="pw-hint" className="hint">Mindestens 10 Zeichen. Einen Passkey können Sie danach hinzufügen.</p>
      </ActionForm>
      <p className="hint">Mit dem Anlegen stimmen Sie der <Link href="/datenschutz">Datenschutzerklärung</Link> zu.</p>
      <p className="muted small-links"><span>Schon ein Konto? <Link href="/login">Anmelden</Link></span></p>
    </AuthShell>
  );
}
