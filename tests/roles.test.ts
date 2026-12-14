import { describe, expect, it } from "bun:test";
import { canChangeRole, canInvite, canRemove, canSeeMembers } from "../src/lib/roles";

describe("Rollen", () => {
  it("Einladen", () => {
    expect(canInvite("owner", "manager")).toBe(true);
    expect(canInvite("owner", "employee")).toBe(true);
    expect(canInvite("owner", "owner")).toBe(false);
    expect(canInvite("manager", "employee")).toBe(true);
    expect(canInvite("manager", "manager")).toBe(false);
    expect(canInvite("employee", "employee")).toBe(false);
  });
  it("Entfernen", () => {
    expect(canRemove("owner", "manager")).toBe(true);
    expect(canRemove("manager", "employee")).toBe(true);
    expect(canRemove("manager", "manager")).toBe(false);
    expect(canRemove("manager", "owner")).toBe(false);
    expect(canRemove("employee", "employee")).toBe(false);
  });
  it("Rollen ändern und Team sehen", () => {
    expect(canChangeRole("owner")).toBe(true);
    expect(canChangeRole("manager")).toBe(false);
    expect(canSeeMembers("manager")).toBe(true);
    expect(canSeeMembers("employee")).toBe(false);
  });
});
