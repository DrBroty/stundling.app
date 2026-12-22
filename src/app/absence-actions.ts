"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import {
  cancelAbsence, createAbsence, decideAbsence, setAttest, TYPE_LABEL, type Attest, type AbsenceType,
} from "@/lib/absence";
import { notify } from "@/lib/push";
import { fmtDay } from "@/lib/time";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

const refresh = () => revalidatePath("/app/abwesenheit", "layout");

export async function requestAbsenceAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const type = str(f, "type") as AbsenceType;
    if (!["urlaub", "krank", "sonder", "ausgleich"].includes(type)) throw new AppError("invalid", "Art ungültig");
    const from = str(f, "from");
    await inCompany(user.id, str(f, "companyId"), (c) =>
      createAbsence(c, user.id, str(f, "companyId"), {
        type, from, to: str(f, "to") || from, note: str(f, "note"), attest: (str(f, "attest") || "keiner") as Attest, userId: str(f, "userId") || undefined,
      }),
    );
    refresh();
    const forOther = str(f, "userId") && str(f, "userId") !== user.id;
    return { ok: type === "krank" ? "Krankmeldung gespeichert. Gute Besserung!" : forOther ? "Eingetragen und genehmigt." : "Antrag gestellt. Die Leitung entscheidet." };
  } catch (e) {
    return fail(e);
  }
}

export async function decideAbsenceAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const approve = str(f, "decision") === "ja";
    await inCompany(user.id, str(f, "companyId"), async (c) => {
      const a = await decideAbsence(c, user.id, str(f, "companyId"), str(f, "id"), approve, str(f, "note"));
      if (a.userId !== user.id) {
        const span = a.to === a.from ? fmtDay(a.from) : `${fmtDay(a.from)} – ${fmtDay(a.to)}`;
        await notify(c, str(f, "companyId"), [a.userId], "absence", {
          title: approve ? "Urlaub genehmigt" : "Antrag abgelehnt", body: `${TYPE_LABEL[a.type]}, ${span}`, url: "/app/abwesenheit", tag: `absence-${str(f, "id")}`,
        });
      }
    });
    refresh();
    return { ok: str(f, "decision") === "ja" ? "Genehmigt." : "Abgelehnt." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelAbsenceAction(f: FormData) {
  const user = await requireUser();
  await inCompany(user.id, str(f, "companyId"), (c) => cancelAbsence(c, user.id, str(f, "companyId"), str(f, "id"))).catch(console.error);
  refresh();
}

export async function setAttestAction(f: FormData) {
  const user = await requireUser();
  await inCompany(user.id, str(f, "companyId"), (c) => setAttest(c, user.id, str(f, "companyId"), str(f, "id"), str(f, "attest") as Attest)).catch(console.error);
  refresh();
}
