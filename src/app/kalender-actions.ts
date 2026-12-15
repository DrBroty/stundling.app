"use server";

import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { createCalendarEntry, deleteCalendarEntry, type Category } from "@/lib/calendar";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

export async function createCalendarEntryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) =>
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
    await asUser(getPool(), user.id, (c) => deleteCalendarEntry(c, user.id, str(f, "companyId"), str(f, "id")));
    revalidatePath("/app/kalender", "layout");
    return { ok: "Gelöscht." };
  } catch (e) {
    return fail(e);
  }
}
