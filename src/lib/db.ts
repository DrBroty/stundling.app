import { Pool } from "pg";

declare global {
  var __pool: Pool | undefined;
}

export function getPool(): Pool {
  if (!globalThis.__pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL fehlt");
    globalThis.__pool = new Pool({ connectionString: url, max: 10 });
  }
  return globalThis.__pool;
}

export type Queryable = Pick<Pool, "query">;

/**
 * Führt `fn` in einer Transaktion mit Benutzerkontext aus. Alle Abfragen auf Mandantendaten
 * MÜSSEN hier laufen: Postgres (RLS) liefert nur Zeilen, die dieser Benutzer sehen darf.
 */
export async function asUser<T>(
  pool: Pick<import("pg").Pool, "connect">,
  userId: string,
  fn: (c: import("pg").PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.user_id', $1, true)", [userId]);
    const r = await fn(client);
    await client.query("commit");
    return r;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
