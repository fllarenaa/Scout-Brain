// Minimal expo-sqlite async API on top of Node's built-in SQLite, so the real mobile store runs in tests.
import { DatabaseSync } from "node:sqlite";

type Params = unknown[];
class Db {
  private db: DatabaseSync;
  constructor(name: string) {
    this.db = new DatabaseSync(name.startsWith(":memory:") || name.startsWith("/") ? name : ":memory:");
  }
  async execAsync(sql: string) {
    this.db.exec(sql);
  }
  async runAsync(sql: string, params: Params = []) {
    const r = this.db.prepare(sql).run(...(params as never[]));
    return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
  }
  async getAllAsync<T>(sql: string, params: Params = []) {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }
  async getFirstAsync<T>(sql: string, params: Params = []) {
    return (this.db.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
  }
  async withTransactionAsync(fn: () => Promise<void>) {
    this.db.exec("BEGIN");
    try {
      await fn();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
}
export async function openDatabaseAsync(name: string) {
  return new Db(name);
}
