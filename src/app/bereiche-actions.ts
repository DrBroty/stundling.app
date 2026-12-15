"use server";

import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { createArea, deleteArea, setAreaTone } from "@/lib/areas";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const fail = (e: unknown): { error: string } => {
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
};
const refresh = () => { revalidatePath("/app/einstellungen", "layout"); revalidatePath("/app/plan", "layout"); };

export async function createAreaAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => createArea(c, user.id, str(f, "companyId"), { name: str(f, "name"), tone: Number(str(f, "tone") || "1") }));
    refresh();
    return { ok: "Angelegt." };
  } catch (e) { return fail(e); }
}

export async function setAreaToneAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => setAreaTone(c, user.id, str(f, "companyId"), str(f, "id"), Number(str(f, "tone"))));
    refresh();
    return { ok: "Gespeichert." };
  } catch (e) { return fail(e); }
}

export async function deleteAreaAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => deleteArea(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Gelöscht." };
  } catch (e) { return fail(e); }
}
