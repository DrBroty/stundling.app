import { describe, expect, it } from "bun:test";
import { checkHealth } from "../src/lib/health";

describe("checkHealth", () => {
  it("200, wenn die Datenbank antwortet", async () => {
    const r = await checkHealth({ query: async () => ({ rows: [] }) } as never);
    expect(r).toEqual({ status: 200, body: { ok: true } });
  });
  it("503 ohne Fehlertext, wenn die Datenbank fehlt", async () => {
    const r = await checkHealth({ query: async () => { throw new Error("secret host db.internal"); } } as never);
    expect(r).toEqual({ status: 503, body: { ok: false } });
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
