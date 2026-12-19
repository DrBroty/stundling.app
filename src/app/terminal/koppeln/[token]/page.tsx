import { pairAction } from "../../../terminal-actions";
import { BrandMark } from "@/components/Brand";

export const metadata = { title: "Terminal koppeln", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Koppeln({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ fehler?: string }> }) {
  const { token } = await params;
  const { fehler } = await searchParams;
  return (
    <main id="inhalt" className="terminal-plain">
      <BrandMark size={48} />
      <h1>Terminal koppeln</h1>
      {fehler && <p className="error" role="alert">Der Link ist abgelaufen oder wurde schon benutzt. Erzeugen Sie in der App einen neuen.</p>}
      <p>Dieses Gerät wird zur Stempeluhr. Mitarbeiter scannen den QR-Code mit ihrem Handy. Nutzen Sie dafür ein Tablet, das im Betrieb bleibt.</p>
      <form action={pairAction}>
        <input type="hidden" name="token" value={token} />
        <button className="primary big">Dieses Gerät als Terminal verwenden</button>
      </form>
    </main>
  );
}
