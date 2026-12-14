import { randomBytes } from "node:crypto";
import { describe, expect, it } from "bun:test";
import { hashPassword, hashToken, newToken, verifyPassword } from "../src/lib/crypto";

// Zufällige Testwerte statt fester Passwörter im Code (Secret-Scanner).
const pw = () => randomBytes(12).toString("hex");

describe("crypto", () => {
  it("prüft Passwörter", async () => {
    const p = pw();
    const h = await hashPassword(p);
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword(p, h)).toBe(true);
    expect(await verifyPassword(pw(), h)).toBe(false);
  });
  it("gleiches Passwort ergibt verschiedene Hashes (Salt)", async () => {
    const p = pw();
    expect(await hashPassword(p)).not.toBe(await hashPassword(p));
  });
  it("fehlender Hash ist nie gültig", async () => {
    expect(await verifyPassword(pw(), null)).toBe(false);
  });
  it("Tokens sind zufällig, Hash ist stabil", () => {
    expect(newToken()).not.toBe(newToken());
    expect(hashToken("a")).toBe(hashToken("a"));
    expect(hashToken("a")).toHaveLength(64);
  });
});
