import { cookies } from "next/headers";
import { getPool } from "@/lib/db";
import { DEVICE_COOKIE, terminalByDevice } from "@/lib/terminal";
import { pinEnabled } from "@/lib/pin";
import { TerminalScreen } from "@/components/TerminalScreen";
import { urls } from "@/lib/hosts";
import "./terminal.css";

export const metadata = { title: "Stempeluhr" };
export const dynamic = "force-dynamic";

export default async function Terminal() {
  const t = await terminalByDevice(getPool(), (await cookies()).get(DEVICE_COOKIE)?.value);
  if (!t) {
    return (
      <main className="narrowcol stack">
        <h1>Stempeluhr</h1>
        <section className="card">
          <p>Dieses Gerät ist nicht als Terminal eingerichtet (oder wurde gesperrt).</p>
          <p className="muted">Der Inhaber oder die Leitung legt unter Firma → Terminals ein Terminal an und öffnet den Koppel-Link auf diesem Gerät.</p>
          <p><a href={`${urls().app}/app`}>Zur App</a></p>
        </section>
      </main>
    );
  }
  return <TerminalScreen name={t.name} company={t.companyName} pin={await pinEnabled(getPool(), (await cookies()).get(DEVICE_COOKIE)?.value)} />;
}
