import { requireUser } from "@/lib/session";
import { confirmEmailAction } from "../../../../actions";

export const metadata = { title: "E-Mail bestätigen", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Bestaetigen({ params }: { params: Promise<{ token: string }> }) {
  await requireUser();
  const { token } = await params;
  return (
    <div className="card narrow">
      <h1>Neue E-Mail-Adresse bestätigen</h1>
      <p className="muted">Mit dem Knopf wird die neue Adresse Ihre Anmelde-Adresse. Die alte Adresse bekommt eine Info-Mail.</p>
      <form action={confirmEmailAction}>
        <input type="hidden" name="token" value={token} />
        <button className="primary">Adresse bestätigen</button>
      </form>
    </div>
  );
}
