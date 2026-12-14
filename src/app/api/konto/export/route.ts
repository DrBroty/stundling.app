import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { exportOwnData } from "@/lib/account";

export const dynamic = "force-dynamic";

/** Alle eigenen Daten als JSON (DSGVO Art. 15/20). */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Nicht angemeldet", { status: 401 });
  const data = await asUser(getPool(), user.id, (c) => exportOwnData(c, user.id));
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="stundling-meine-daten.json"',
      "cache-control": "no-store",
    },
  });
}
