"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { endSession, requireUser, startSession } from "@/lib/session";
import {
  AppError, getMemberships, acceptInvitationAsUser, acceptInvitationNewUser, changeRole, createInvitation,
  createPasswordReset, loginWithPassword, registerOwner, removeMember, resetPassword, revokeInvitation,
} from "@/lib/service";
import { deletePasskey } from "@/lib/webauthn";
import { appUrl, inviteLink, mailTexts, resetLink, sendMail } from "@/lib/mail";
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
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/app");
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
    const { token, email } = await asUser(getPool(), user.id, (c) =>
      createInvitation(c, user.id, companyId, { email: str(f, "email"), role }),
    );
    const link = inviteLink(token);
    const company = (await getMemberships(getPool(), user.id).catch(() => [])).find((m) => m.companyId === companyId);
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

export async function revokeInviteAction(f: FormData) {
  const user = await requireUser();
  await asUser(getPool(), user.id, (c) => revokeInvitation(c, user.id, str(f, "companyId"), str(f, "id"))).catch(console.error);
  revalidatePath("/app");
}

export async function removeMemberAction(f: FormData) {
  const user = await requireUser();
  const companyId = str(f, "companyId");
  const target = str(f, "userId");
  await asUser(getPool(), user.id, (c) => removeMember(c, user.id, companyId, target)).catch(console.error);
  if (target === user.id) redirect("/app");
  revalidatePath("/app");
}

export async function changeRoleAction(f: FormData) {
  const user = await requireUser();
  const role = str(f, "role") as Role;
  if (!["owner", "manager", "employee"].includes(role)) return;
  await asUser(getPool(), user.id, (c) => changeRole(c, user.id, str(f, "companyId"), str(f, "userId"), role)).catch(console.error);
  revalidatePath("/app");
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
