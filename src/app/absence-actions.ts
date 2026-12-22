"use server";

import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import {
  absentHint, cancelAbsence, createAbsence, decideAbsence, setAttest, TYPE_LABEL, type Attest, type AbsenceType,
} from "@/lib/absence";
import { notify } from "@/lib/push";
import { fmtDay } from "@/lib/time";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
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
    const from = str(f, "from"), to = str(f, "to") || from, cid = str(f, "companyId");
    const info: { shortened?: number } = {};
    const hint = await inCompany(user.id, cid, async (c) => {
      await createAbsence(c, user.id, cid, {
        type, from, to, note: str(f, "note"), attest: (str(f, "attest") || "keiner") as Attest, userId: str(f, "userId") || undefined,
      }, info);
      return absentHint(c, cid, from, to, str(f, "userId") || user.id);
    });
    refresh();
    const forOther = str(f, "userId") && str(f, "userId") !== user.id;
    const done = type === "krank" ? `Krankmeldung gespeichert.${forOther ? "" : " Gute Besserung!"}${info.shortened ? " Der Urlaub in dieser Zeit wurde gekürzt." : ""}`
      : forOther ? "Eingetragen und genehmigt." : "Antrag gestellt. Die Leitung entscheidet.";
    return { ok: done + hint };
  } catch (e) {
    return fail(e);
  }
}

export async function decideAbsenceAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const approve = str(f, "decision") === "ja";
    const hint = await inCompany(user.id, str(f, "companyId"), async (c) => {
      const a = await decideAbsence(c, user.id, str(f, "companyId"), str(f, "id"), approve, str(f, "note"));
      if (a.userId !== user.id) {
        const span = a.to === a.from ? fmtDay(a.from) : `${fmtDay(a.from)} – ${fmtDay(a.to)}`;
        await notify(c, str(f, "companyId"), [a.userId], "absence", {
          title: approve ? "Urlaub genehmigt" : "Antrag abgelehnt", body: `${TYPE_LABEL[a.type]}, ${span}`, url: "/app/abwesenheit", tag: `absence-${str(f, "id")}`,
        });
      }
      return approve ? absentHint(c, str(f, "companyId"), a.from, a.to, a.userId) : "";
    });
    refresh();
    return { ok: approve ? `Genehmigt.${hint}` : "Abgelehnt." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelAbsenceAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => cancelAbsence(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Storniert." };
  } catch (e) {
    return fail(e);
  }
}

export async function setAttestAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => setAttest(c, user.id, str(f, "companyId"), str(f, "id"), str(f, "attest") as Attest));
    refresh();
    return { ok: "Attest-Hinweis gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
