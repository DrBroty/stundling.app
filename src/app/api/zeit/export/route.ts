import { NextResponse } from "next/server";
import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { rateLimited } from "@/lib/ratelimit";
import { canSeeMembers } from "@/lib/roles";
import { getMemberships, listFormerMembers, listMembers } from "@/lib/service";
import type { Member } from "@/lib/service";
import { loadMonth } from "@/lib/worktime";
import { entriesCsv, monthPdf, summaryCsv, type PersonMonth } from "@/lib/reports";
import { monthRange } from "@/lib/time";
import { costRows, costsCsv } from "@/lib/costs";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

/**
 * Downloads für einen Monat: art=pdf (Monatsnachweis einer Person), csv (Einträge), summen (je Person, nur Leitung).
 * Alles läuft unter dem Benutzerkontext (RLS): Fremde Daten sind nicht erreichbar, auch nicht mit geratenen IDs.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return bad("Nicht angemeldet", 401);
  if (rateLimited(`export:${user.id}`, 30, 60_000)) return bad("Zu viele Anfragen", 429);
  const q = new URL(req.url).searchParams;
  const art = q.get("art") ?? "";
  const firma = q.get("firma") ?? "";
  const month = q.get("monat") ?? "";
  const person = q.get("person") ?? user.id;
  if (!["pdf", "csv", "summen", "kosten"].includes(art) || !UUID.test(firma) || !monthRange(month) || (person !== "alle" && !UUID.test(person))) {
    return bad("Ungültige Anfrage");
  }

  const now = new Date();
  const result = await asUser(getPool(), user.id, async (c) => {
    const current = (await getMemberships(c, user.id)).find((m) => m.companyId === firma);
    if (!current) return { status: 404 as const };
    const lead = canSeeMembers(current.role);
    if ((art === "summen" || art === "kosten" || person === "alle") && !lead) return { status: 403 as const };
    if (person !== "alle" && person !== user.id && !lead) return { status: 403 as const };
    if (art === "pdf" && person === "alle") return { status: 400 as const };

    // Ausgeschiedene: einzeln immer abrufbar, in Listen für die Monate, in denen sie noch dabei waren
    const all = person === "alle" || art === "summen" || art === "kosten";
    const members: Member[] = lead ? [...await listMembers(c, firma), ...await listFormerMembers(c, firma, all ? monthRange(month)!.first : undefined)] : [{ userId: user.id, name: user.name, email: user.email, role: current.role }];
    const wanted = all ? members : members.filter((m) => m.userId === person);
    if (!wanted.length) return { status: 404 as const };
    const items: PersonMonth[] = [];
    for (const m of wanted) {
      const data = await loadMonth(c, firma, m.userId, month, now);
      if (data) items.push({ person: { userId: m.userId, name: m.name, email: m.email }, data });
    }
    const costs = art === "kosten" ? await costRows(c, firma, wanted, month, now, loadMonth) : [];
    return { status: 200 as const, items, costs, companyName: current.companyName };
  });
  if (result.status !== 200) return bad("Nicht erlaubt oder nicht gefunden", result.status);

  const headers = (type: string, file: string) => ({
    "content-type": type,
    "content-disposition": `attachment; filename="${file}"`,
    "cache-control": "no-store",
  });
  if (art === "pdf") {
    const pdf = monthPdf({ companyName: result.companyName, person: result.items[0].person, data: result.items[0].data, now });
    return new Response(new Uint8Array(pdf), { headers: headers("application/pdf", `monatsnachweis-${month}.pdf`) });
  }
  if (art === "kosten") return new Response(costsCsv(result.costs, month), { headers: headers("text/csv; charset=utf-8", `personalkosten-${month}.csv`) });
  const csv = art === "summen" ? summaryCsv(result.items, month) : entriesCsv(result.items, now);
  return new Response(csv, { headers: headers("text/csv; charset=utf-8", `${art === "summen" ? "summen" : "eintraege"}-${month}.csv`) });
}
