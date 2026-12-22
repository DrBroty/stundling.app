"use server";

import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import { createCalendarEntry, deleteCalendarEntry, type Category } from "@/lib/calendar";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

export async function createCalendarEntryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      createCalendarEntry(c, user.id, str(f, "companyId"), { day: str(f, "day"), time: str(f, "time"), title: str(f, "title"), category: str(f, "category") as Category, note: str(f, "note") }),
    );
    revalidatePath("/app/kalender", "layout");
    return { ok: "Eingetragen." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCalendarEntryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deleteCalendarEntry(c, user.id, str(f, "companyId"), str(f, "id")));
    revalidatePath("/app/kalender", "layout");
    return { ok: "Gelöscht." };
  } catch (e) {
    return fail(e);
  }
}
