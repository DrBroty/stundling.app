import { requireUser } from "@/lib/session";
import { asUser, getPool } from "@/lib/db";
import { ActionForm } from "@/components/ActionForm";
import { PushToggle } from "@/components/PushToggle";
import { SettingsHead } from "@/components/SettingsHead";
import { pushEnabled, vapidPublicKey } from "@/lib/push";
import { savePrefsAction } from "../../../push-actions";

export const metadata = { title: "Mitteilungen" };
export const dynamic = "force-dynamic";

export default async function Mitteilungen() {
  const user = await requireUser();
  const prefs = await asUser(getPool(), user.id, async (c) =>
    (await c.query("select plan, absence, reminder, staffing from push_prefs where user_id = $1", [user.id])).rows[0] ?? { plan: true, absence: true, reminder: true, staffing: true });
  return (
    <div className="settings">
      <SettingsHead title="Mitteilungen" />
      {pushEnabled() ? (
        <>
          <h2 className="settings-group">Dieses Gerät</h2>
          <section className="card"><PushToggle publicKey={vapidPublicKey()} /></section>
          <h2 className="settings-group">Worüber</h2>
          <section className="card">
            <ActionForm action={savePrefsAction} submit="" auto>
              <div className="check-list">
                <label><input type="checkbox" name="plan" defaultChecked={prefs.plan} />Dienstplan veröffentlicht</label>
                <label><input type="checkbox" name="absence" defaultChecked={prefs.absence} />Urlaub genehmigt oder abgelehnt</label>
                <label><input type="checkbox" name="reminder" defaultChecked={prefs.reminder} />Erinnerung, wenn die Schicht begonnen hat und nicht gestempelt wurde</label>
                <label><input type="checkbox" name="staffing" defaultChecked={prefs.staffing} />Unterbesetzung im Plan (nur Leitung)</label>
              </div>
            </ActionForm>
          </section>
        </>
      ) : (
        <p className="muted">Benachrichtigungen sind noch nicht eingerichtet.</p>
      )}
    </div>
  );
}
