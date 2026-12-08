import { migrations } from "./migrations";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** Database abstraction: PostgreSQL in production, embedded PGlite (Postgres in WASM) for zero-install local use. */
export interface Db extends Queryable {
  kind: "postgres" | "pglite";
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function openDb(opts: { url: string | null; dataDir?: string; memory?: boolean }): Promise<Db> {
  if (opts.url) {
    const { default: pg } = await import("pg");
    // Return bigint/numeric as numbers (sync cursors stay well within 2^53).
    pg.types.setTypeParser(20, (v: string) => Number(v));
    const pool = new pg.Pool({ connectionString: opts.url, max: 10 });
    const db: Db = {
      kind: "postgres",
      query: (sql, params) => pool.query(sql, params as unknown[]) as never,
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const out = await fn({ query: (s, p) => client.query(s, p as unknown[]) as never });
          await client.query("COMMIT");
          return out;
        } catch (e) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw e;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const pglite = opts.memory ? new PGlite() : new PGlite(`${opts.dataDir ?? "./data"}/pglite`);
  await pglite.waitReady;
  const fixRows = <T>(r: { rows: unknown[] }) => ({ rows: r.rows.map(normalizeRow) as T[] });
  let chain: Promise<unknown> = Promise.resolve();
  return {
    kind: "pglite",
    query: async (sql, params) => fixRows(await pglite.query(sql, params as unknown[])),
    tx(fn) {
      // PGlite has a single connection: serialize transactions.
      const run = chain.then(() => pglite.transaction((t) => fn({ query: async (s, p) => fixRows(await t.query(s, p as unknown[])) })));
      chain = run.catch(() => undefined);
      return run;
    },
    close: () => pglite.close(),
  };
}

function normalizeRow(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = typeof v === "bigint" ? Number(v) : v;
  return out;
}

export async function migrate(db: Db, log: (m: string) => void = () => undefined): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const { rows } = await db.query<{ version: number }>("SELECT version FROM schema_migrations");
  const done = new Set(rows.map((r) => Number(r.version)));
  for (const m of migrations) {
    if (done.has(m.version)) continue;
    await db.tx(async (q) => {
      for (const stmt of splitSql(m.sql)) await q.query(stmt);
      await q.query("INSERT INTO schema_migrations(version, name) VALUES ($1, $2)", [m.version, m.name]);
    });
    log(`applied migration ${m.version} ${m.name}`);
  }
}

function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*\n/)
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
    .filter(Boolean);
}
