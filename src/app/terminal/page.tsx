import { cookies } from "next/headers";
import { getPool } from "@/lib/db";
import { DEVICE_COOKIE, terminalByDevice } from "@/lib/terminal";
import { pinEnabled } from "@/lib/pin";
import { TerminalScreen } from "@/components/TerminalScreen";
import { urls } from "@/lib/hosts";
import { BrandMark } from "@/components/Brand";
import "./terminal.css";

export const metadata = { title: "Stempeluhr", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Terminal() {
  const t = await terminalByDevice(getPool(), (await cookies()).get(DEVICE_COOKIE)?.value);
  if (!t) {
    return (
      <main id="inhalt" className="terminal-plain">
        <BrandMark size={48} />
        <h1>Stempeluhr</h1>
        <p>Dieses Gerät ist nicht als Terminal eingerichtet (oder wurde gesperrt).</p>
        <p className="muted">Der Inhaber oder die Leitung legt unter Einstellungen, Terminals ein Terminal an und öffnet den Koppel-Link auf diesem Gerät.</p>
        <a className="btn" href={`${urls().app}/app`}>Zur App</a>
      </main>
    );
  }
  return <TerminalScreen name={t.name} company={t.companyName} pin={await pinEnabled(getPool(), (await cookies()).get(DEVICE_COOKIE)?.value)} />;
}
