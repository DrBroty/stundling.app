/** Beim Serverstart: ohne gültigen DATA_KEY startet die App nicht (nie still im Klartext weiterlaufen). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { assertDataKey } = await import("./lib/datacrypt");
  assertDataKey();
}
