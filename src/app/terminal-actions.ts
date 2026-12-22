"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { currentUser, requireUser } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import { rateLimited } from "@/lib/ratelimit";
import { createTerminal, deleteTerminal, DEVICE_COOKIE, newPairing, pairDevice, redeemAndStamp, revokeTerminal, saveTerminalGeo, type GeoMode } from "@/lib/terminal";
import { clearPin, resetPin, setTerminalPinEnabled } from "@/lib/pin";
import { urls } from "@/lib/hosts";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");
/** Koppel-Links gehören auf die Terminal-Adresse: Der Geräteschlüssel (Cookie) gilt nur dort. */
const base = () => urls().terminal;

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

const refresh = () => revalidatePath("/app/firma", "layout");

/** Der Koppel-Link wird nur jetzt angezeigt. */
export async function createTerminalAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const token = await inCompany(user.id, str(f, "companyId"), (c) => createTerminal(c, user.id, str(f, "companyId"), { name: str(f, "name"), locationId: str(f, "locationId") || null }));
    refresh();
    return { ok: "Terminal angelegt. Öffnen Sie den Link jetzt am Tablet (30 Minuten gültig).", link: `${base()}/koppeln/${token}` };
  } catch (e) {
    return fail(e);
  }
}

export async function newPairingAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const token = await inCompany(user.id, str(f, "companyId"), (c) => newPairing(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Neuer Koppel-Link (30 Minuten gültig).", link: `${base()}/koppeln/${token}` };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeTerminalAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => revokeTerminal(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Terminal gesperrt." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTerminalAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => deleteTerminal(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Terminal gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

/** Tablet: Koppel-Link bestätigen. Setzt den Geräteschlüssel. */
export async function pairAction(f: FormData) {
  const token = str(f, "token");
  if (rateLimited(`pair:${token.slice(0, 8)}`, 10, 600_000)) redirect(`/terminal/koppeln/${token}?fehler=1`);
  const r = await pairDevice(getPool(), token);
  if (!r) redirect(`/terminal/koppeln/${token}?fehler=1`);
  (await cookies()).set(DEVICE_COOKIE, r.deviceToken, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 10 * 365 * 86400,
  });
  redirect("/terminal");
}

/** Handy: Code einlösen und stempeln. */
export async function stampCodeAction(f: FormData) {
  const code = str(f, "code");
  let result: string;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/s/${code}`)}`);
  try {
    if (rateLimited(`stamp:${user.id}`, 20, 60_000)) throw new AppError("rate", "Zu viele Versuche. Bitte kurz warten.");
    const lat = Number(str(f, "lat")), lng = Number(str(f, "lng")), acc = Number(str(f, "acc"));
    const pos = str(f, "lat") && str(f, "lng") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng, accuracy: str(f, "acc") && Number.isFinite(acc) ? acc : null } : null;
    const r = await asUser(getPool(), user.id, (c) => redeemAndStamp(c, user.id, code, new Date(), pos));
    result = `ok=${r.action}&firma=${encodeURIComponent(r.company)}&geo=${r.geo}`;
  } catch (e) {
    result = `fehler=${encodeURIComponent(e instanceof AppError ? e.message : "Das hat nicht geklappt. Bitte erneut scannen.")}`;
    if (!(e instanceof AppError)) console.error(e);
  }
  redirect(`/s/${encodeURIComponent(code)}?${result}`);
}

export async function saveTerminalGeoAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const lat = str(f, "lat") ? Number(str(f, "lat")) : null, lng = str(f, "lng") ? Number(str(f, "lng")) : null;
    if ((lat !== null && !Number.isFinite(lat)) || (lng !== null && !Number.isFinite(lng))) throw new AppError("invalid", "Position ungültig");
    await inCompany(user.id, str(f, "companyId"), (c) =>
      saveTerminalGeo(c, user.id, str(f, "companyId"), str(f, "id"), { mode: str(f, "mode") as GeoMode, lat, lng, radius: Math.round(Number(str(f, "radius"))) }),
    );
    refresh();
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}

/** Neue PIN erzeugen (für sich selbst oder, als Leitung, für eine Person). Die PIN erscheint nur jetzt. */
export async function resetPinAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const target = str(f, "userId") || user.id;
    const pin = await inCompany(user.id, str(f, "companyId"), (c) => resetPin(c, user.id, str(f, "companyId"), target));
    revalidatePath("/app", "layout");
    return { ok: `Neue PIN: ${pin}. Sie wird nur jetzt angezeigt. Eine alte PIN gilt nicht mehr.` };
  } catch (e) {
    return fail(e);
  }
}

export async function clearPinAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => clearPin(c, user.id, str(f, "companyId"), str(f, "userId") || user.id));
    revalidatePath("/app", "layout");
    return { ok: "PIN gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function setTerminalPinAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => setTerminalPinEnabled(c, user.id, str(f, "companyId"), str(f, "id"), f.get("on") === "on"));
    refresh();
    return { ok: "Gespeichert." };
  } catch (e) {
    return fail(e);
  }
}
