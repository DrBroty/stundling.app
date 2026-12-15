"use server";

import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { updateProfile } from "@/lib/account";
import { saveEmployment } from "@/lib/employment";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

export async function updateProfileAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) =>
      updateProfile(c, user.id, {
        name: str(f, "name"), street: str(f, "street"), zip: str(f, "zip"), city: str(f, "city"), phone: str(f, "phone"), birthday: str(f, "birthday"),
      }),
    );
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveEmploymentAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const num = (k: string) => Number(str(f, k).replace(",", ".") || "0");
    const n = { weeklyHours: num("weeklyHours"), vacationDays: num("vacationDays"), carryover: num("carryover"), balanceStartHours: num("balanceStartHours") };
    if (Object.values(n).some((v) => !Number.isFinite(v))) throw new AppError("invalid", "Bitte Zahlen eingeben");
    await asUser(getPool(), user.id, (c) =>
      saveEmployment(c, user.id, str(f, "companyId"), str(f, "userId"), {
        ...n, carryoverYear: Number(str(f, "year")), startDay: str(f, "startDay"), personnelNo: str(f, "personnelNo"), jobTitle: str(f, "jobTitle"), entryDate: str(f, "entryDate"), qualification: str(f, "qualification"), springer: f.get("springer") === "on", locationId: str(f, "locationId") || null,
        prepMinutes: f.has("prepHours") ? Math.round(num("prepHours") * 60) : undefined,
      }),
    );
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
