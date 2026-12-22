import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyLogin } from "@/components/Passkey";
import { currentUser } from "@/lib/session";
import { safeNext } from "@/lib/next-path";
import { AuthShell } from "@/components/AuthShell";
import { ClearPageCache } from "@/components/ClearPageCache";

export const metadata = { title: "Anmelden", description: "Bei Stundling anmelden: mit E-Mail und Passwort oder mit Passkey.", alternates: { canonical: "/login" } };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const target = safeNext(next);
  if (await currentUser()) redirect(target);
  return (
    <AuthShell title="Willkommen zurück" lead="Melden Sie sich an und stempeln Sie los.">
      <ClearPageCache />
      {reset && <output className="ok">Passwort geändert. Bitte neu anmelden.</output>}
      <ActionForm action={loginAction} submit="Anmelden">
        <input type="hidden" name="next" value={target} />
        <label htmlFor="email">E-Mail</label>
        <input id="email" name="email" type="email" autoComplete="username webauthn" inputMode="email" required />
        <label htmlFor="password">Passwort</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        <p className="hint field-link"><Link href="/forgot">Passwort vergessen?</Link></p>
      </ActionForm>
      <div className="divider"><span>oder</span></div>
      <PasskeyLogin next={target} />
      <p className="small-links muted"><span>Noch kein Konto? <Link href="/register">Firma anlegen</Link></span></p>
    </AuthShell>
  );
}
