"use server";

import { cookies, headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { endSession, requireUser, startSession } from "@/lib/session";
import { inCompany } from "@/lib/access";
import { safeNext } from "@/lib/next-path";
import {
  AppError, getMemberships, acceptInvitationAsUser, acceptInvitationNewUser, changeRole, createInvitation,
  createPasswordReset, loginWithPassword, registerOwner, removeMember, resetPassword, revokeInvitation,
} from "@/lib/service";
import { deletePasskey } from "@/lib/webauthn";
import { changePassword, confirmEmailChange, deleteAccount, requestEmailChange, revokeOtherSessions, revokeSession } from "@/lib/account";
import { hashToken } from "@/lib/crypto";
import { SESSION_COOKIE } from "@/lib/session";
import { appUrl, emailChangeLink, inviteLink, mailTexts, resetLink, sendMail } from "@/lib/mail";
import type { Role } from "@/lib/roles";

export type FormState = { error?: string; ok?: string; link?: string } | undefined;

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function ip(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
}

async function guard(action: string, extra = "", max = 10, windowMs = 60_000) {
  if (rateLimited(`${action}:${await ip()}:${extra}`, max, windowMs))
    throw new AppError("rate", "Zu viele Versuche. Bitte kurz warten.");
}

function fail(e: unknown): { error: string } {
  unstable_rethrow(e); // Weiterleitung (z. B. zur Anmeldung) nicht verschlucken
  if (e instanceof AppError) return { error: e.message };
  console.error(e);
  return { error: "Unerwarteter Fehler" };
}

export async function registerAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    await guard("register");
    const { userId } = await registerOwner(getPool(), {
      email: str(f, "email"), name: str(f, "name"), password: str(f, "password"), companyName: str(f, "companyName"),
    });
    await startSession(userId);
    // Willkommensmail: ein Fehler beim Senden darf die Registrierung nie scheitern lassen
    await sendMail({
      to: str(f, "email").trim().toLowerCase(),
      ...mailTexts.welcome(str(f, "name").trim(), str(f, "companyName").trim(), `${appUrl()}/app`),
    }).catch((e) => console.error("Willkommensmail fehlgeschlagen", e));
  } catch (e) {
    return fail(e);
  }
  redirect("/app");
}

export async function loginAction(_: FormState, f: FormData): Promise<FormState> {
  const next = str(f, "next");
  try {
    const email = str(f, "email").trim().toLowerCase();
    await guard("login", email, 8, 5 * 60_000);
    const userId = await loginWithPassword(getPool(), email, str(f, "password"));
    await startSession(userId);
  } catch (e) {
    return fail(e);
  }
  redirect(safeNext(next));
}

export async function logoutAction() {
  await endSession();
  redirect("/abgemeldet");
}

export async function inviteAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const companyId = str(f, "companyId");
    const role = str(f, "role") as Role;
    if (role !== "manager" && role !== "employee") throw new AppError("invalid", "Ungültige Rolle");
    const { token, email } = await inCompany(user.id, companyId, (c) =>
      createInvitation(c, user.id, companyId, { email: str(f, "email"), role }),
    );
    const link = inviteLink(token);
    const company = (await asUser(getPool(), user.id, (c) => getMemberships(c, user.id)).catch(() => [])).find((m) => m.companyId === companyId);
    const sent = await sendMail({ to: email, ...mailTexts.invite(company?.companyName ?? "Ihrem Team", link) }).catch((e) => {
      console.error("Mailversand fehlgeschlagen", e);
      return false;
    });
    revalidatePath("/app");
    return {
      ok: sent ? `Einladung per E-Mail an ${email} gesendet. Link zum Weitergeben:` : `Einladung für ${email} erstellt. E-Mail-Versand ist nicht aktiv, bitte Link weitergeben:`,
      link,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInviteAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => revokeInvitation(c, user.id, str(f, "companyId"), str(f, "id")));
    revalidatePath("/app");
    return { ok: "Einladung zurückgezogen." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(_: FormState, f: FormData): Promise<FormState> {
  let self = false;
  try {
    const user = await requireUser();
    const companyId = str(f, "companyId");
    const target = str(f, "userId");
    await asUser(getPool(), user.id, (c) => removeMember(c, user.id, companyId, target));
    if (target === user.id) self = true;
    revalidatePath("/app");
  } catch (e) {
    return fail(e);
  }
  if (self) redirect("/app");
  return { ok: "Entfernt." };
}

export async function changeRoleAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    const role = str(f, "role") as Role;
    if (!["owner", "manager", "employee"].includes(role)) throw new AppError("invalid", "Rolle ungültig");
    await inCompany(user.id, str(f, "companyId"), (c) => changeRole(c, user.id, str(f, "companyId"), str(f, "userId"), role));
    revalidatePath("/app");
    return { ok: "Rolle geändert." };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePasskeyAction(f: FormData) {
  const user = await requireUser();
  await asUser(getPool(), user.id, (c) => deletePasskey(c, user.id, str(f, "id")));
  revalidatePath("/app");
}

export async function acceptInviteAction(_: FormState, f: FormData): Promise<FormState> {
  const token = str(f, "token");
  try {
    await guard("accept", "", 10, 5 * 60_000);
    const { currentUser } = await import("@/lib/session");
    const user = await currentUser();
    if (user) {
      await asUser(getPool(), user.id, (c) => acceptInvitationAsUser(c, token, user.id));
    } else {
      const { userId } = await acceptInvitationNewUser(getPool(), token, {
        name: str(f, "name"), password: str(f, "password"),
      });
      await startSession(userId);
    }
  } catch (e) {
    return fail(e);
  }
  redirect("/app");
}

export async function forgotAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const email = str(f, "email").trim().toLowerCase();
    await guard("forgot", email, 3, 15 * 60_000);
    const r = await createPasswordReset(getPool(), email);
    if (r) {
      await sendMail({ to: r.email, ...mailTexts.reset(resetLink(r.token)) }).catch((e) =>
        console.error("Mailversand fehlgeschlagen", e),
      );
    }
    // Immer dieselbe Antwort, damit niemand herausfinden kann, welche Adressen es gibt.
    return { ok: "Wenn es ein Konto mit dieser Adresse gibt, haben wir einen Link geschickt." };
  } catch (e) {
    return fail(e);
  }
}

export async function resetAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    await guard("reset", "", 10, 15 * 60_000);
    if (str(f, "password") !== str(f, "password2")) return { error: "Die Passwörter sind nicht gleich" };
    await resetPassword(getPool(), str(f, "token"), str(f, "password"));
  } catch (e) {
    return fail(e);
  }
  redirect("/login?reset=1");
}

export async function themeAction() {
  const jar = await cookies();
  const cur = jar.get("theme")?.value;
  const next = cur === "light" ? "dark" : cur === "dark" ? "auto" : "light";
  jar.set("theme", next, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  revalidatePath("/", "layout");
}

export async function setThemeAction(formData: FormData) {
  const v = formData.get("theme");
  const next = v === "light" || v === "dark" ? v : "auto";
  (await cookies()).set("theme", next, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  revalidatePath("/", "layout");
}

// ---------- Nutzerkonto ----------

async function sessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/** ID der aktuellen Sitzung (damit sie beim Abmelden anderer Geräte bleibt). */
async function currentSessionId(userId: string): Promise<string | null> {
  const t = await sessionToken();
  if (!t) return null;
  const r = await asUser(getPool(), userId, (c) => c.query("select id from sessions where token_hash=$1 and user_id=$2", [hashToken(t), userId]));
  return r.rows[0]?.id ?? null;
}

export async function changePasswordAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await guard("pwchange", user.id, 5, 15 * 60_000);
    if (str(f, "password") !== str(f, "password2")) return { error: "Die neuen Passwörter sind nicht gleich" };
    const keep = await currentSessionId(user.id);
    await asUser(getPool(), user.id, (c) => changePassword(c, user.id, str(f, "current"), str(f, "password"), keep));
    await sendMail({ to: user.email, ...mailTexts.passwordChanged() }).catch((e) => console.error("Mail fehlgeschlagen", e));
    revalidatePath("/app/konto");
    return { ok: "Passwort geändert. Andere Geräte sind abgemeldet." };
  } catch (e) {
    return fail(e);
  }
}

export async function requestEmailChangeAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await guard("emailchange", user.id, 5, 15 * 60_000);
    const r = await asUser(getPool(), user.id, (c) => requestEmailChange(c, user.id, str(f, "email"), str(f, "password")));
    if (r) await sendMail({ to: r.email, ...mailTexts.emailChange(emailChangeLink(r.token)) }).catch((e) => console.error("Mail fehlgeschlagen", e));
    // Gleiche Antwort, ob die Adresse frei ist oder nicht (kein Verraten, wer ein Konto hat).
    return { ok: "Wir haben einen Link an die neue Adresse geschickt. Die Adresse ändert sich erst nach dem Klick." };
  } catch (e) {
    return fail(e);
  }
}

export async function confirmEmailAction(f: FormData) {
  const user = await requireUser();
  let to = "/app/konto?email=ok";
  try {
    const r = await asUser(getPool(), user.id, (c) => confirmEmailChange(c, user.id, str(f, "token")));
    await sendMail({ to: r.oldEmail, ...mailTexts.emailChanged(r.email) }).catch((e) => console.error("Mail fehlgeschlagen", e));
  } catch (e) {
    to = "/app/konto?email=fehler";
    if (!(e instanceof AppError)) console.error(e);
  }
  redirect(to);
}

export async function revokeSessionAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await asUser(getPool(), user.id, (c) => revokeSession(c, user.id, str(f, "id")));
    revalidatePath("/app/konto");
    return { ok: "Abgemeldet." };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeOtherSessionsAction(): Promise<FormState> {
  try {
    const user = await requireUser();
    const t = await sessionToken();
    await asUser(getPool(), user.id, (c) => revokeOtherSessions(c, user.id, t));
    revalidatePath("/app/konto");
    return { ok: "Alle anderen Sitzungen beendet." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteAccountAction(_: FormState, f: FormData): Promise<FormState> {
  try {
    const user = await requireUser();
    await guard("accdelete", user.id, 5, 15 * 60_000);
    if (str(f, "confirm").trim().toLowerCase() !== "löschen") return { error: "Bitte „löschen“ eintippen" };
    await asUser(getPool(), user.id, (c) => deleteAccount(c, user.id, str(f, "password")));
    await sendMail({ to: user.email, ...mailTexts.accountDeleted() }).catch((e) => console.error("Mail fehlgeschlagen", e));
    await endSession();
  } catch (e) {
    return fail(e);
  }
  redirect("/abgemeldet");
}
