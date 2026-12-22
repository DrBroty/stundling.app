"use server";

import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import { updateProfile } from "@/lib/account";
import { savePay, saveRules } from "@/lib/pay";
import { addBooking, saveCarryoverExpiry, type BookingKind } from "@/lib/balance";
import { saveEmployment } from "@/lib/employment";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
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
    await inCompany(user.id, str(f, "companyId"), (c) =>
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

export async function savePayAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const euro = Number(str(f, "hourly").replace(",", ".") || "0");
    if (!Number.isFinite(euro)) throw new AppError("invalid", "Bitte eine Zahl eingeben");
    await inCompany(user.id, str(f, "companyId"), (c) => savePay(c, user.id, str(f, "companyId"), str(f, "userId"), { hourlyEuro: euro, minijob: f.get("minijob") === "on" }));
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveRulesAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const n = (k: string) => Number(str(f, k).replace(",", "."));
    await inCompany(user.id, str(f, "companyId"), (c) => saveRules(c, user.id, str(f, "companyId"), { nightPct: n("night"), sundayPct: n("sunday"), holidayPct: n("holiday") }));
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function addBookingAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const kind = str(f, "kind") as BookingKind;
    const hours = Number(str(f, "hours").replace(",", "."));
    if (!Number.isFinite(hours)) throw new AppError("invalid", "Bitte Stunden als Zahl eingeben");
    // Auszahlung und Jahresabschluss ziehen ab: Eingabe als positive Zahl ist üblich, wir drehen das Vorzeichen.
    const signed = kind === "korrektur" ? hours : -Math.abs(hours);
    await inCompany(user.id, str(f, "companyId"), (c) => addBooking(c, user.id, str(f, "companyId"), str(f, "userId"), { day: str(f, "day"), hours: signed, kind, note: str(f, "note") }));
    revalidatePath("/app", "layout");
    return { ok: "Gebucht." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveExpiryAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const value = f.get("never") === "on" ? "" : `${str(f, "month").padStart(2, "0")}-${str(f, "dayOfMonth").padStart(2, "0")}`;
    await inCompany(user.id, str(f, "companyId"), (c) => saveCarryoverExpiry(c, user.id, str(f, "companyId"), value));
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
