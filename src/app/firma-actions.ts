"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError, removeMember } from "@/lib/service";
import { setHolidayOptions, addLocation, createCompany, deleteCompany, transferOwnership, updateCompany, updateLocation } from "@/lib/company";
import { rateLimited } from "@/lib/ratelimit";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

const refresh = () => revalidatePath("/app", "layout");

export async function updateCompanyAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      updateCompany(c, user.id, str(f, "companyId"), {
        name: str(f, "name"), street: str(f, "street"), zip: str(f, "zip"), city: str(f, "city"), phone: str(f, "phone"), state: str(f, "state"),
      }),
    );
    refresh();
    return { ok: "Firmendaten gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function createCompanyAction(_: FormState, f: FormData): Promise<FormState> {
  let id: string;
  try {
    const user = await requireUser();
    id = await asUser(getPool(), user.id, (c) => createCompany(c, user.id, str(f, "name")));
  } catch (e) {
    return fail(e);
  }
  refresh();
  redirect(`/app/firma?firma=${id}`);
}

export async function addLocationAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => addLocation(c, user.id, str(f, "companyId"), { name: str(f, "name"), address: str(f, "address"), state: str(f, "state") }));
    refresh();
    return { ok: "Standort angelegt." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateLocationAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      updateLocation(c, user.id, str(f, "companyId"), str(f, "id"), { name: str(f, "name"), address: str(f, "address"), state: str(f, "state") }),
    );
    refresh();
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

export async function transferOwnershipAction(_: FormState, f: FormData): Promise<FormState> {
  let companyId = "";
  try {
    const user = await requireUser();
    companyId = str(f, "companyId");
    await asUser(getPool(), user.id, (c) => transferOwnership(c, user.id, companyId, str(f, "userId")));
  } catch (e) {
    return fail(e);
  }
  refresh();
  redirect(`/app/firma?firma=${companyId}`);
}

export async function leaveCompanyAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => removeMember(c, user.id, str(f, "companyId"), user.id));
  } catch (e) {
    return fail(e);
  }
  refresh();
  redirect("/app");
}

export async function deleteCompanyAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    if (rateLimited(`companydelete:${user.id}`, 5, 15 * 60_000)) throw new AppError("rate", "Zu viele Versuche. Bitte kurz warten.");
    await asUser(getPool(), user.id, (c) => deleteCompany(c, user.id, str(f, "companyId"), str(f, "password"), str(f, "confirm")));
  } catch (e) {
    return fail(e);
  }
  refresh();
  redirect("/app");
}

export async function setHolidayOptionsAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => setHolidayOptions(c, user.id, str(f, "companyId"), f.getAll("extra").map(String)));
    revalidatePath("/app", "layout");
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
