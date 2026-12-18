import Link from "next/link";
import { Icon } from "@/components/Icon";
import { resetAction } from "@/app/actions";
import { AuthShell } from "@/components/AuthShell";
import { ActionForm } from "@/components/ActionForm";
import { getPool } from "@/lib/db";
import { isResetTokenValid } from "@/lib/service";

export const metadata = { title: "Neues Passwort", robots: { index: false } };

export default async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await isResetTokenValid(getPool(), token)))
    return (
      <div className="status-box">
        <span className="status-ico"><Icon name="alert" /></span>
        <h1>Link ungültig</h1>
        <p className="muted">Der Link ist abgelaufen oder wurde schon benutzt. Fordern Sie einen neuen an, er gilt dann wieder für kurze Zeit.</p>
        <div className="row"><Link className="btn primary" href="/forgot">Neuen Link anfordern</Link></div>
      </div>
    );
  return (
    <AuthShell title="Neues Passwort" lead="Wählen Sie ein neues Passwort.">
      <ActionForm action={resetAction} submit="Passwort speichern">
        <input type="hidden" name="token" value={token} />
        <label htmlFor="password">Neues Passwort (mind. 10 Zeichen)</label>
        <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
        <label htmlFor="password2">Wiederholen</label>
        <input id="password2" name="password2" type="password" autoComplete="new-password" minLength={10} required />
      </ActionForm>
      <p className="muted hint">Alle angemeldeten Geräte werden danach abgemeldet.</p>
    </AuthShell>
  );
}
