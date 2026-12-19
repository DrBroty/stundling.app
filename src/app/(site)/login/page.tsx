import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyLogin } from "@/components/Passkey";
import { currentUser } from "@/lib/session";
import { AuthShell } from "@/components/AuthShell";
import { ClearPageCache } from "@/components/ClearPageCache";

export const metadata = { title: "Anmelden", description: "Bei Stundling anmelden: mit E-Mail und Passwort oder mit Passkey.", alternates: { canonical: "/login" } };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
  if (await currentUser()) redirect(safeNext);
  return (
    <AuthShell title="Willkommen zurück" lead="Melden Sie sich an und stempeln Sie los.">
      <ClearPageCache />
      {reset && <output className="ok">Passwort geändert. Bitte neu anmelden.</output>}
      <ActionForm action={loginAction} submit="Anmelden">
        <input type="hidden" name="next" value={safeNext} />
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="username webauthn" inputMode="email" required />
        <label htmlFor="password">Passwort</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p className="hint field-link"><Link href="/forgot">Passwort vergessen?</Link></p>
      </ActionForm>
      <div className="divider"><span>oder</span></div>
      <PasskeyLogin next={safeNext} />
      <p className="small-links muted"><span>Noch kein Konto? <Link href="/register">Firma anlegen</Link></span></p>
    </AuthShell>
  );
}
