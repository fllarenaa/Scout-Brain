import * as SQLite from "expo-sqlite";
import type { SyncEntity } from "@scout/types";
import type { LocalRecord, LocalStore } from "@scout/sync-engine";

/**
 * SQLite-backed LocalStore for the mobile app: every record and the pending-change queue
 * live on the device, so the app is fully usable offline and survives restarts.
 */
interface Row {
  entity: string;
  id: string;
  data: string;
  base: string | null;
  version: number;
  deleted: number;
  created_at: string;
  updated_at: string;
  dirty: number;
  rev: number;
  mutation_id: string | null;
  rejected_reason: string | null;
}

const toRecord = (r: Row): LocalRecord =>
  ({
    entity: r.entity as SyncEntity,
    id: r.id,
    data: JSON.parse(r.data),
    base: r.base ? JSON.parse(r.base) : null,
    version: r.version,
    deleted: !!r.deleted,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    dirty: !!r.dirty,
    rev: r.rev,
    mutationId: r.mutation_id,
    rejectedReason: r.rejected_reason,
  }) as LocalRecord;

export async function openSqliteStore(name: string): Promise<LocalStore> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (
      entity TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      base TEXT,
      version INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      dirty INTEGER NOT NULL DEFAULT 0,
      rev INTEGER NOT NULL DEFAULT 0,
      mutation_id TEXT,
      rejected_reason TEXT,
      PRIMARY KEY (entity, id)
    );
    CREATE INDEX IF NOT EXISTS records_dirty ON records(dirty, updated_at);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  const upsert = (r: LocalRecord) =>
    db.runAsync(
      `INSERT OR REPLACE INTO records (entity, id, data, base, version, deleted, created_at, updated_at, dirty, rev, mutation_id, rejected_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        r.entity,
        r.id,
        JSON.stringify(r.data),
        r.base ? JSON.stringify(r.base) : null,
        r.version,
        r.deleted ? 1 : 0,
        r.createdAt,
        r.updatedAt,
        r.dirty ? 1 : 0,
        r.rev,
        r.mutationId,
        r.rejectedReason,
      ],
    );

  return {
    async get(entity, id) {
      const row = await db.getFirstAsync<Row>("SELECT * FROM records WHERE entity = ? AND id = ?", [entity, id]);
      return row ? (toRecord(row) as never) : null;
    },
    async list(entity) {
      return (await db.getAllAsync<Row>("SELECT * FROM records WHERE entity = ?", [entity])).map(toRecord) as never;
    },
    async put(record) {
      await upsert(record);
    },
    async putMany(records) {
      await db.withTransactionAsync(async () => {
        for (const r of records) await upsert(r);
      });
    },
    async listDirty(limit) {
      return (await db.getAllAsync<Row>("SELECT * FROM records WHERE dirty = 1 AND rejected_reason IS NULL ORDER BY updated_at ASC LIMIT ?", [limit])).map(toRecord);
    },
    async countDirty() {
      return (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM records WHERE dirty = 1"))?.n ?? 0;
    },
    async getMeta(key) {
      return (await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", [key]))?.value ?? null;
    },
    async setMeta(key, value) {
      await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [key, value]);
    },
    async clear() {
      await db.execAsync("DELETE FROM records; DELETE FROM meta;");
    },
  };
}
