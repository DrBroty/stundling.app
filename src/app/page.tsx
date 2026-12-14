import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";

export default async function Home() {
  if (await currentUser()) redirect("/app");
  return (
    <div className="card hero">
      <h1>Arbeitszeit, Dienstplan und Urlaub für Ihr Team</h1>
      <p className="muted">Stundling läuft auf Handy, Tablet und Computer. Hosting in der EU.</p>
      <div className="row">
        <Link className="btn primary" href="/register">Firma anlegen</Link>
        <Link className="btn" href="/login">Anmelden</Link>
      </div>
    </div>
  );
}
