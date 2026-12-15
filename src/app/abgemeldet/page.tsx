import Link from "next/link";
import Image from "next/image";
import { ClearPageCache } from "@/components/ClearPageCache";

export const metadata = { title: "Abgemeldet" };

export default function Abgemeldet() {
  return (
    <div className="narrow">
      <ClearPageCache />
      <div className="card center">
        <Image src="/icon.svg" alt="" width={64} height={64} unoptimized />
        <h1>Bis bald!</h1>
        <p className="muted">Sie sind abgemeldet. Ihre Zeiten sind gespeichert.</p>
        <div className="row center-row">
          <Link className="btn primary" href="/login">Wieder anmelden</Link>
          <Link className="btn" href="/">Zur Startseite</Link>
        </div>
      </div>
    </div>
  );
}
