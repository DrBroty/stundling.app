import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "../actions";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyLogin } from "@/components/Passkey";
import { currentUser } from "@/lib/session";
import { AuthShell } from "@/components/AuthShell";
import { ClearPageCache } from "@/components/ClearPageCache";

export const metadata = { title: "Anmelden" };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
  if (await currentUser()) redirect(safeNext);
  return (
    <AuthShell title="Willkommen zurück" lead="Melden Sie sich an und stempeln Sie los.">
      <ClearPageCache />
      {reset && <output className="ok" style={{ display: "block" }}>Passwort geändert. Bitte neu anmelden.</output>}
      <PasskeyLogin next={safeNext} />
      <div className="divider"><span>oder mit Passwort</span></div>
      <ActionForm action={loginAction} submit="Anmelden">
        <input type="hidden" name="next" value={safeNext} />
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="username webauthn" required />
        <label htmlFor="password">Passwort</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </ActionForm>
      <p className="muted small-links"><Link href="/forgot">Passwort vergessen?</Link><span>Noch kein Konto? <Link href="/register">Firma anlegen</Link></span></p>
    </AuthShell>
  );
}
