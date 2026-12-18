import Link from "next/link";
import { Icon } from "@/components/Icon";
import { acceptInviteAction } from "@/app/actions";
import { AuthShell } from "@/components/AuthShell";
import { ActionForm } from "@/components/ActionForm";
import { getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { getInvitation } from "@/lib/service";
import { ROLE_LABEL } from "@/lib/roles";

export const metadata = { title: "Einladung", robots: { index: false } };

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await getInvitation(getPool(), token);
  if (!inv)
    return (
      <div className="status-box">
        <span className="status-ico"><Icon name="mail" /></span>
        <h1>Einladung ungültig</h1>
        <p className="muted">Der Link ist abgelaufen oder wurde schon benutzt. Bitten Sie Ihre Leitung um eine neue Einladung.</p>
        <div className="row"><Link className="btn" href="/login">Zur Anmeldung</Link></div>
      </div>
    );
  const user = await currentUser();
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <AuthShell title={`Einladung von ${inv.companyName}`} lead="Sie wurden zum Team eingeladen.">
        <dl className="kv invite-kv"><div><dt>Rolle</dt><dd>{ROLE_LABEL[inv.role]}</dd></div><div><dt>E-Mail</dt><dd>{inv.email}</dd></div></dl>
        {user ? (
          user.email === inv.email ? (
            <ActionForm action={acceptInviteAction} submit="Einladung annehmen">
              <input type="hidden" name="token" value={token} />
            </ActionForm>
          ) : (
            <p className="error">Sie sind als {user.email} angemeldet. Die Einladung gilt für {inv.email}. Bitte abmelden und mit der richtigen Adresse fortfahren.</p>
          )
        ) : inv.userExists ? (
          <><p>Für diese Adresse gibt es schon ein Konto.</p><Link className="btn primary" href={`/login?next=${next}`}>Anmelden und annehmen</Link></>
        ) : (
          <ActionForm action={acceptInviteAction} submit="Konto erstellen und beitreten">
            <input type="hidden" name="token" value={token} />
            <label htmlFor="name">Ihr Name</label>
            <input id="name" name="name" autoComplete="name" required maxLength={100} />
            <label htmlFor="password">Passwort (mindestens 10 Zeichen)</label>
            <input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          </ActionForm>
        )}
    </AuthShell>
  );
}
