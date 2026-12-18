import Link from "next/link";
import { ClearPageCache } from "@/components/ClearPageCache";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Abgemeldet", robots: { index: false } };

export default function Abgemeldet() {
  return (
    <div className="status-box">
      <ClearPageCache />
      <span className="status-ico"><Icon name="check" /></span>
      <h1>Bis bald!</h1>
      <p className="muted">Sie sind abgemeldet. Ihre Zeiten sind gespeichert.</p>
      <div className="row">
        <Link className="btn primary" href="/login">Wieder anmelden</Link>
        <Link className="btn" href="/">Zur Startseite</Link>
      </div>
    </div>
  );
}
