"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/session";
import { companyOf, inCompany } from "@/lib/access";
import { AppError } from "@/lib/service";
import {
  copyWeek, createLocation, createShift, createTemplate, deleteLocation, deleteShift, deleteTemplate, listTemplates, moveShift,
  setPublished, updateShift, type ShiftInput,
} from "@/lib/plan";
import { createRule, deleteRule, weekGapCount } from "@/lib/rules";
import { notify } from "@/lib/push";
import { createClosure, deleteClosure } from "@/lib/closures";
import { absentHint } from "@/lib/absence";
import { addDays, fmtDay } from "@/lib/time";
import { applyPattern, createPattern, deletePattern } from "@/lib/patterns";
import { decideSwap, offerSwap, takeSwap, withdrawSwap } from "@/lib/swap";
import type { FormState } from "./actions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

const refresh = () => revalidatePath("/app/plan", "layout");

function shiftInput(f: FormData): ShiftInput {
  return {
    day: str(f, "day"), start: str(f, "start"), end: str(f, "end"), breakMinutes: Number(str(f, "breakMinutes") || "0"),
    userId: str(f, "userId") || null, locationId: str(f, "locationId") || null, title: str(f, "title"), note: str(f, "note"),
  };
}

export async function createShiftAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const companyId = str(f, "companyId");
    const input = shiftInput(f);
    const templateId = str(f, "templateId");
    const weekdays = f.getAll("wd").map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    const untilDay = str(f, "untilDay");
    let hint = "";
    const n = await inCompany(user.id, companyId, async (c) => {
      if (templateId) {
        const t = (await listTemplates(c, companyId)).find((x) => x.id === templateId);
        if (!t) throw new AppError("invalid", "Vorlage nicht gefunden");
        input.start = t.start;
        input.end = t.end;
        input.breakMinutes = t.breakMinutes;
        if (!input.title) input.title = t.name;
        if (!input.locationId) input.locationId = t.locationId;
      }
      const count = await createShift(c, user.id, companyId, input, weekdays.length && untilDay ? { weekdays, untilDay } : undefined);
      if (input.userId) hint = await absentHint(c, companyId, input.day, weekdays.length && untilDay ? untilDay : input.day, input.userId);
      return count;
    });
    refresh();
    return { ok: (n === 1 ? "Schicht angelegt (Entwurf)." : `${n} Schichten angelegt (Entwurf).`) + hint };
  } catch (e) {
    return fail(e);
  }
}

export async function updateShiftAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const cid = str(f, "companyId"), input = shiftInput(f);
    const hint = await inCompany(user.id, cid, async (c) => {
      await updateShift(c, cid, str(f, "shiftId"), input);
      return input.userId ? absentHint(c, cid, input.day, input.day, input.userId) : "";
    });
    refresh();
    return { ok: `Gespeichert.${hint}` };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteShiftAction(_: FormState, f: FormData): Promise<FormState> {
  const companyId = str(f, "companyId");
  try {
    const user = await requireUser();
    const scope = str(f, "scope") === "series" ? "series" : "one";
    await inCompany(user.id, companyId, (c) => deleteShift(c, companyId, str(f, "shiftId"), scope));
    refresh();
  } catch (e) {
    return fail(e);
  }
  redirect(`/app/plan?firma=${companyId}&woche=${encodeURIComponent(str(f, "woche"))}`);
}

/** Verschieben per Ziehen oder Tippen (aufgerufen von der Plantafel). */
export async function moveShiftAction(companyId: string, shiftId: string, userId: string | null, day: string): Promise<{ error?: string; warning?: string }> {
  try {
    const user = await requireUser();
    const hint = await inCompany(user.id, companyId, async (c) => {
      await moveShift(c, companyId, shiftId, { userId, day });
      return userId ? absentHint(c, companyId, day, day, userId) : "";
    });
    refresh();
    return hint ? { warning: `Verschoben.${hint}` } : {};
  } catch (e) {
    return fail(e);
  }
}

export async function publishWeekAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const publish = str(f, "publish") === "1";
    const companyId = str(f, "companyId"), woche = str(f, "woche");
    const n = await inCompany(user.id, companyId, async (c) => {
      const users = new Set<string>();
      const count = await setPublished(c, companyId, woche, 7, publish, str(f, "ort") || null, users);
      if (publish && count > 0) {
        users.delete(user.id);
        await notify(c, companyId, [...users], "plan", {
          title: "Dienstplan veröffentlicht", body: `Ihre Schichten ab ${fmtDay(woche)} stehen im Plan.`, url: "/app/plan", tag: `plan-${woche}`,
        });
        const gaps = await weekGapCount(c, companyId, woche);
        if (gaps > 0) {
          const leads = await c.query("select user_id from memberships where company_id = $1 and role in ('owner','manager') and user_id <> $2", [companyId, user.id]);
          await notify(c, companyId, leads.rows.map((r) => r.user_id), "staffing", {
            title: "Unterbesetzung im Plan", body: `Woche ab ${fmtDay(woche)}: ${gaps} ${gaps === 1 ? "Lücke" : "Lücken"} bei der Mindestbesetzung.`, url: "/app/plan?ansicht=besetzung", tag: `gaps-${woche}`,
          });
        }
      }
      return count;
    });
    refresh();
    if (n === 0) return { ok: publish ? "Alles war schon veröffentlicht." : "Nichts zurückzunehmen." };
    return { ok: publish ? `${n} Schichten veröffentlicht. Mitarbeiter sehen sie jetzt.` : `${n} Schichten zurückgenommen (wieder Entwurf).` };
  } catch (e) {
    return fail(e);
  }
}

export async function copyWeekAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const cid = str(f, "companyId"), target = str(f, "target"), weeks = Number(str(f, "weeks") || "1");
    let hint = "";
    const r = await inCompany(user.id, cid, async (c) => {
      const res = await copyWeek(c, user.id, cid, str(f, "woche"), target, weeks, str(f, "ort") || null);
      hint = await absentHint(c, cid, target, addDays(target, weeks * 7 - 1));
      return res;
    });
    refresh();
    return { ok: `${r.created} Schichten kopiert (Entwurf).${r.open ? ` ${r.open} davon ohne Person, weil sie sich überschnitten hätten.` : ""}${hint}` };
  } catch (e) {
    return fail(e);
  }
}

export async function createLocationAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => createLocation(c, str(f, "companyId"), str(f, "name")));
    refresh();
    return { ok: "Standort angelegt." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteLocationAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deleteLocation(c, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Standort gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function createTemplateAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      createTemplate(c, str(f, "companyId"), {
        name: str(f, "name"), start: str(f, "start"), end: str(f, "end"), breakMinutes: Number(str(f, "breakMinutes") || "0"), locationId: str(f, "locationId") || null,
      }),
    );
    refresh();
    return { ok: "Vorlage angelegt." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTemplateAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deleteTemplate(c, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Vorlage gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function createRuleAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const num = (k: string) => Number(str(f, k).replace(",", "."));
    await inCompany(user.id, str(f, "companyId"), (c) =>
      createRule(c, user.id, str(f, "companyId"), {
        name: str(f, "name"), locationId: str(f, "locationId") || null, children: num("children"), ratio: num("ratio"),
        from: str(f, "from"), to: str(f, "to"), weekdays: f.getAll("wd").map(Number), minQualified: Number(str(f, "minQualified") || "0"),
      }),
    );
    refresh();
    return { ok: "Regel angelegt." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRuleAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deleteRule(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Regel gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function createPatternAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const n = Math.min(56, Math.max(0, Number(str(f, "length"))));
    const days = Array.from({ length: n }, (_x, i) => str(f, `d${i}`) || null);
    await inCompany(user.id, str(f, "companyId"), (c) => createPattern(c, str(f, "companyId"), { name: str(f, "name"), days }));
    refresh();
    return { ok: "Schichtmodell angelegt." };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePatternAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deletePattern(c, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Schichtmodell gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function applyPatternAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const r = await inCompany(user.id, str(f, "companyId"), (c) =>
      applyPattern(c, user.id, str(f, "companyId"), str(f, "patternId"), str(f, "userId"), str(f, "startDay"), Number(str(f, "weeks") || "0")),
    );
    refresh();
    const skip = [r.skippedOverlap ? `${r.skippedOverlap} wegen Überschneidung` : "", r.skippedAbsence ? `${r.skippedAbsence} wegen Abwesenheit` : ""].filter(Boolean);
    return { ok: `${r.created} Schichten angelegt (Entwurf).${skip.length ? ` Übersprungen: ${skip.join(", ")}.` : ""}` };
  } catch (e) {
    return fail(e);
  }
}

export async function createClosureAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) =>
      createClosure(c, user.id, str(f, "companyId"), {
        kind: str(f, "kind") as "schliesstag" | "teamtag", name: str(f, "name"), from: str(f, "from"), to: str(f, "to") || str(f, "from"), locationId: str(f, "locationId") || null,
      }),
    );
    refresh();
    return { ok: "Eingetragen." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteClosureAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, str(f, "companyId"), (c) => deleteClosure(c, user.id, str(f, "companyId"), str(f, "id")));
    refresh();
    return { ok: "Gelöscht." };
  } catch (e) {
    return fail(e);
  }
}

export async function offerSwapAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("shifts", str(f, "shiftId")), (c) => offerSwap(c, str(f, "shiftId"), str(f, "toUser") || null, str(f, "note")));
    refresh();
    return { ok: "Angeboten. Sobald jemand übernimmt, entscheidet die Leitung." };
  } catch (e) {
    return fail(e);
  }
}

export async function takeSwapAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("shift_swaps", str(f, "id")), (c) => takeSwap(c, str(f, "id")));
    refresh();
    return { ok: "Übernommen. Die Leitung muss noch zustimmen." };
  } catch (e) {
    return fail(e);
  }
}

export async function withdrawSwapAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("shift_swaps", str(f, "id")), (c) => withdrawSwap(c, str(f, "id")));
    refresh();
    return { ok: "Erledigt." };
  } catch (e) {
    return fail(e);
  }
}

export async function decideSwapAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await inCompany(user.id, companyOf("shift_swaps", str(f, "id")), (c) => decideSwap(c, str(f, "id"), str(f, "decision") === "ja", str(f, "note")));
    refresh();
    return { ok: str(f, "decision") === "ja" ? "Genehmigt, die Schicht ist übertragen." : "Abgelehnt." };
  } catch (e) {
    return fail(e);
  }
}
