import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "../actions";
import { ActionForm } from "@/components/ActionForm";
import { PasskeyLogin } from "@/components/Passkey";
import { currentUser } from "@/lib/session";
import { ClearPageCache } from "@/components/ClearPageCache";

export const metadata = { title: "Anmelden" };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/app";
  if (await currentUser()) redirect(safeNext);
  return (
    <div className="narrow">
      <ClearPageCache />
      <div className="card">
        <h1>Anmelden</h1>
        {reset && <output className="ok" style={{ display: "block" }}>Passwort geändert. Bitte neu anmelden.</output>}
        <PasskeyLogin next={safeNext} />
        <hr style={{ margin: "1.25rem 0", border: 0, borderTop: "1px solid var(--border)" }} />
        <ActionForm action={loginAction} submit="Mit Passwort anmelden">
          <input type="hidden" name="next" value={safeNext} />
          <label htmlFor="email">E-Mail</label>
          <input id="email" name="email" type="email" autoComplete="username webauthn" required />
          <label htmlFor="password">Passwort</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
        </ActionForm>
      </div>
      <p className="muted"><Link href="/forgot">Passwort vergessen?</Link></p>
      <p className="muted">Noch kein Konto? <Link href="/register">Firma anlegen</Link></p>
    </div>
  );
}
