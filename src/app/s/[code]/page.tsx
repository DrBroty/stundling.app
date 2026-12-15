import Link from "next/link";
import { redirect } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { peekCode } from "@/lib/terminal";
import { stampCodeAction } from "../../terminal-actions";

export const metadata = { title: "Stempeln" };
export const dynamic = "force-dynamic";

export default async function Scan({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ ok?: string; firma?: string; fehler?: string }> }) {
  const { code } = await params;
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/s/${code}`)}`);

  if (sp.ok === "start" || sp.ok === "stop") {
    return (
      <main className="narrowcol stack">
        <h1>{sp.ok === "start" ? "Eingestempelt" : "Ausgestempelt"}</h1>
        <section className="card">
          <p>{sp.ok === "start" ? "Ihre Zeit läuft jetzt" : "Ihre Zeit ist beendet"}{sp.firma ? ` (${sp.firma})` : ""}.</p>
          <p><Link className="btn" href="/app/zeit">Zur Zeiterfassung</Link></p>
        </section>
      </main>
    );
  }

  const peek = await asUser(getPool(), user.id, (c) => peekCode(c, user.id, code));
  return (
    <main className="narrowcol stack">
      <h1>Stempeln</h1>
      <section className="card">
        {sp.fehler && <p className="error" role="alert">{sp.fehler}</p>}
        {!peek && <p>Dieser Code ist unbekannt. Bitte am Tablet scannen.</p>}
        {peek && peek.state !== "open" && !sp.fehler && <p>{peek.state === "used" ? "Dieser Code wurde schon benutzt." : "Dieser Code ist abgelaufen."} Bitte den neuen Code am Tablet scannen.</p>}
        {peek && !peek.member && <p>Sie gehören nicht zu {peek.companyName}.</p>}
        {peek && peek.state === "open" && peek.member && (
          <form action={stampCodeAction}>
            <input type="hidden" name="code" value={code} />
            <p>{peek.companyName}, Terminal „{peek.terminalName}“</p>
            <button className="primary">{peek.running ? "Jetzt ausstempeln" : "Jetzt einstempeln"}</button>
          </form>
        )}
      </section>
    </main>
  );
}
