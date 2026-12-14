export type Role = "owner" | "manager" | "employee";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Inhaber",
  manager: "Leitung",
  employee: "Mitarbeiter",
};

/** Welche Rolle darf welche Rolle einladen? */
export function canInvite(actor: Role, target: Role): boolean {
  if (actor === "owner") return target === "manager" || target === "employee";
  if (actor === "manager") return target === "employee";
  return false;
}

/** Wer darf ein Mitglied mit Rolle `target` entfernen? */
export function canRemove(actor: Role, target: Role): boolean {
  if (actor === "owner") return true;
  if (actor === "manager") return target === "employee";
  return false;
}

export function canChangeRole(actor: Role): boolean {
  return actor === "owner";
}

export function canSeeMembers(actor: Role): boolean {
  return actor === "owner" || actor === "manager";
}
