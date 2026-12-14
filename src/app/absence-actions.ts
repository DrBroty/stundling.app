"use server";

import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import {
  cancelAbsence, createAbsence, decideAbsence, setAttest, setCarryover, setVacationDays, type Attest, type AbsenceType,
} from "@/lib/absence";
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
    if (!["urlaub", "krank", "sonder"].includes(type)) throw new AppError("invalid", "Art ungültig");
    const from = str(f, "from");
    await asUser(getPool(), user.id, (c) =>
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
    await asUser(getPool(), user.id, (c) =>
      decideAbsence(c, user.id, str(f, "companyId"), str(f, "id"), str(f, "decision") === "ja", str(f, "note")),
    );
    refresh();
    return { ok: str(f, "decision") === "ja" ? "Genehmigt." : "Abgelehnt." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelAbsenceAction(f: FormData) {
  const user = await requireUser();
  await asUser(getPool(), user.id, (c) => cancelAbsence(c, user.id, str(f, "companyId"), str(f, "id"))).catch(console.error);
  refresh();
}

export async function setAttestAction(f: FormData) {
  const user = await requireUser();
  await asUser(getPool(), user.id, (c) => setAttest(c, user.id, str(f, "companyId"), str(f, "id"), str(f, "attest") as Attest)).catch(console.error);
  refresh();
}

export async function saveVacationAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const num = (k: string) => Number(str(f, k).replace(",", "."));
    const days = num("days"), carry = num("carryover") || 0;
    if (!Number.isFinite(days) || !Number.isFinite(carry)) throw new AppError("invalid", "Bitte Zahlen eingeben");
    const companyId = str(f, "companyId"), userId = str(f, "userId"), year = Number(str(f, "year"));
    await asUser(getPool(), user.id, async (c) => {
      await setVacationDays(c, user.id, companyId, userId, days);
      await setCarryover(c, user.id, companyId, userId, year, carry);
    });
    refresh();
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
