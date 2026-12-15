import { pairAction } from "../../../terminal-actions";

export const metadata = { title: "Terminal koppeln" };
export const dynamic = "force-dynamic";

export default async function Koppeln({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ fehler?: string }> }) {
  const { token } = await params;
  const { fehler } = await searchParams;
  return (
    <main className="narrowcol stack">
      <h1>Terminal koppeln</h1>
      <section className="card">
        {fehler && <p className="error" role="alert">Der Link ist abgelaufen oder wurde schon benutzt. Erzeugen Sie in der App einen neuen.</p>}
        <p>Dieses Gerät wird zur Stempeluhr. Mitarbeiter scannen den QR-Code mit ihrem Handy. Nutzen Sie dafür ein Tablet, das im Betrieb bleibt.</p>
        <form action={pairAction}>
          <input type="hidden" name="token" value={token} />
          <button className="primary">Dieses Gerät als Terminal verwenden</button>
        </form>
      </section>
    </main>
  );
}
