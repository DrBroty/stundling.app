import { Pool } from "pg";
import { assertDataKey } from "../src/lib/datacrypt";
import { resetDemoDb, seedDemo } from "../src/lib/demo";

// Setzt die Demo-Datenbank zurück und füllt sie neu. Läuft nur gegen den eigenen Demo-Postgres.
const admin = new Pool({ connectionString: process.env.DATABASE_MIGRATE_URL });
const app = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  if (process.env.DEMO_MODE !== "1") throw new Error("Nur mit DEMO_MODE=1 (Schutz vor der echten Datenbank)");
  if (!process.env.DATABASE_MIGRATE_URL?.includes("postgres-demo")) throw new Error("DATABASE_MIGRATE_URL zeigt nicht auf postgres-demo");
  assertDataKey();
  await resetDemoDb(admin);
  const pw = process.env.APP_DB_PASSWORD;
  if (!pw) throw new Error("APP_DB_PASSWORD fehlt");
  await admin.query("select set_config('stundling.pw', $1, false)", [pw]);
  await admin.query(`do $$ begin execute format('alter role stundling_app login password %L', current_setting('stundling.pw')); end $$`);
  const r = await seedDemo(app);
  console.log(`Demo neu angelegt: ${Object.keys(r.people).length} Personen.`);
})()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => Promise.all([admin.end(), app.end()]));
