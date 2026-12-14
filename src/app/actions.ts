"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { endSession, requireUser, startSession } from "@/lib/session";
import {
  AppError, acceptInvitationAsUser, acceptInvitationNewUser, changeRole, createInvitation,
  loginWithPassword, registerOwner, removeMember, revokeInvitation,
} from "@/lib/service";
import { deletePasskey } from "@/lib/webauthn";
import { inviteLink } from "@/lib/mail";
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
  redirect("/login");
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
    console.log(`[Einladung] ${email}: ${link}`);
    revalidatePath("/app");
    return { ok: `Einladung für ${email} erstellt. Link weitergeben:`, link };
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
