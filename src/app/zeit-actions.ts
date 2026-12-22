"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/session";
import { companyOf, inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import { approveMonth, revokeApproval } from "@/lib/approval";
import { signMonth, type SignerRole } from "@/lib/signature";
import { cancelEntry, correctEntry, createManualEntry, saveSettings, type ManualInput } from "@/lib/worktime";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

function manualInput(f: FormData): ManualInput {
  return {
    day: str(f, "day"), start: str(f, "start"), end: str(f, "end"),
    breakMinutes: Number(str(f, "breakMinutes") || "0"), note: str(f, "note"), reason: str(f, "reason"),
  };
}

export async function manualEntryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const target = str(f, "userId") || user.id;
    await inCompany(user.id, str(f, "companyId"), (c) => createManualEntry(c, user.id, str(f, "companyId"), target, manualInput(f)));
    revalidatePath("/app/zeit", "layout");
    return { ok: "Eintrag gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function correctEntryAction(_: FormState, f: FormData): Promise<FormState> {
  const entryId = str(f, "entryId");
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("work_entries", entryId), (c) => correctEntry(c, user.id, entryId, manualInput(f)));
    revalidatePath("/app/zeit", "layout");
    return { ok: "Korrektur gespeichert und protokolliert." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelEntryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("work_entries", str(f, "entryId")), (c) => cancelEntry(c, user.id, str(f, "entryId"), str(f, "reason")));
    revalidatePath("/app/zeit", "layout");
  } catch (e) {
    return fail(e);
  }
  redirect("/app/zeit");
}

export async function saveSettingsAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const num = (k: string) => Number(str(f, k).replace(",", "."));
    const weeklyHours = num("weeklyHours");
    const balanceStartHours = num("balanceStartHours") || 0;
    if (!Number.isFinite(weeklyHours) || !Number.isFinite(balanceStartHours)) throw new AppError("invalid", "Bitte Zahlen eingeben");
    await inCompany(user.id, str(f, "companyId"), (c) =>
      saveSettings(c, user.id, str(f, "companyId"), str(f, "userId"), { weeklyHours, balanceStartHours, startDay: str(f, "startDay") }),
    );
    revalidatePath("/app/zeit", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function approveMonthAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => approveMonth(c, user.id, str(f, "companyId"), str(f, "userId"), str(f, "month")));
    revalidatePath("/app/zeit", "layout");
    return { ok: "Monat freigegeben." };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeApprovalAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      revokeApproval(c, user.id, str(f, "companyId"), str(f, "userId"), str(f, "month"), str(f, "reason")),
    );
    revalidatePath("/app/zeit", "layout");
    return { ok: "Freigabe aufgehoben." };
  } catch (e) {
    return fail(e);
  }
}

export async function signMonthAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const role = str(f, "role") as SignerRole;
    await inCompany(user.id, str(f, "companyId"), (c) =>
      signMonth(c, user.id, str(f, "companyId"), str(f, "userId"), str(f, "month"), role, str(f, "strokes")),
    );
    revalidatePath("/app/zeit", "layout");
    return { ok: "Unterschrift gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
