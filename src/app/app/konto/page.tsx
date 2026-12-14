import { requireUser } from "@/lib/session";
import { asUser, getPool } from "@/lib/db";
import { listPasskeys } from "@/lib/webauthn";
import { PasskeyAdd } from "@/components/Passkey";
import { deletePasskeyAction, logoutAction } from "../../actions";

export const metadata = { title: "Konto" };
export const dynamic = "force-dynamic";

export default async function Konto() {
  const user = await requireUser();
  const passkeys = await asUser(getPool(), user.id, (c) => listPasskeys(c, user.id));
  return (
    <>
      <h1>Konto</h1>
      <div className="grid">
        <section className="card">
          <h2>{user.name}</h2>
          <p className="muted">{user.email}</p>
          <form action={logoutAction}><button>Abmelden</button></form>
        </section>
        <section className="card">
          <h2>Anmeldung per Passkey</h2>
          <p className="muted">Mit Fingerabdruck, Gesicht oder Gerätecode anmelden, ohne Passwort.</p>
          <ul className="list">
            {passkeys.map((p) => (
              <li key={p.id} className="row between">
                <span>{p.label} <span className="muted">· {p.createdAt.toLocaleDateString("de-DE")}</span></span>
                <form action={deletePasskeyAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <button className="small danger">Löschen</button>
                </form>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: ".75rem" }}><PasskeyAdd /></div>
        </section>
      </div>
    </>
  );
}
