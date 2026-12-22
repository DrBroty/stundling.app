import { Pool } from "pg";
import { migrate } from "../src/lib/migrate";
import { assertDataKey } from "../src/lib/datacrypt";
import { encryptExisting } from "../src/lib/pii";
import { fillBasis } from "../src/lib/approval";

// Migrationen laufen als Eigentümer-Rolle (umgeht RLS). Die App nutzt DATABASE_URL (stundling_app).
const url = process.env.DATABASE_MIGRATE_URL ?? process.env.DATABASE_URL;
const pool = new Pool({ connectionString: url });
(async () => {
  // Ohne Schlüssel gar nicht erst migrieren: Deploy bricht ab, die alte Version bleibt online.
  assertDataKey();
  const applied = await migrate(pool);
  console.log(applied.length ? `Migrationen angewendet: ${applied.join(", ")}` : "Keine neuen Migrationen.");
  const enc = await encryptExisting(pool);
  console.log(`Verschlüsselt: ${enc.users} Personen, ${enc.absences} Krankmeldungen.`);
  const filled = await fillBasis(pool);
  if (filled) console.log(`Freigaben mit festgehaltenem Soll ergänzt: ${filled}`);
  const pw = process.env.APP_DB_PASSWORD;
  if (pw) {
    await pool.query("select set_config('stundling.pw', $1, false)", [pw]);
    await pool.query(`do $$ begin execute format('alter role stundling_app login password %L', current_setting('stundling.pw')); end $$`);
    console.log("Passwort der Rolle stundling_app gesetzt.");
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
