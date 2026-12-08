import type { EntityDataMap, ISODate, SyncEntity } from "@scout/types";

/**
 * A record as stored on a device. `data` is what the user sees; `base` is the
 * last version confirmed by the server and is used for three-way merges.
 */
export interface LocalRecord<E extends SyncEntity = SyncEntity> {
  entity: E;
  id: string;
  data: EntityDataMap[E];
  /** Server version this record is based on. 0 = never acknowledged by the server. */
  version: number;
  base: EntityDataMap[E] | null;
  deleted: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** True while there are local changes the server has not acknowledged. */
  dirty: boolean;
  /** Increments on every local edit; lets the engine detect edits made while a push is in flight. */
  rev: number;
  /** Id of the pending mutation — reused across retries so the server can de-duplicate. */
  mutationId: string | null;
  /** Set when the server refused the change for a non-retryable reason. Cleared on next edit. */
  rejectedReason: string | null;
}

/** Storage adapter. Implemented with SQLite on mobile and a persisted map on web/desktop. */
export interface LocalStore {
  get<E extends SyncEntity>(entity: E, id: string): Promise<LocalRecord<E> | null>;
  list<E extends SyncEntity>(entity: E): Promise<LocalRecord<E>[]>;
  put(record: LocalRecord): Promise<void>;
  putMany(records: LocalRecord[]): Promise<void>;
  /** Dirty records that are not blocked by a rejection, oldest edit first. */
  listDirty(limit: number): Promise<LocalRecord[]>;
  countDirty(): Promise<number>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  /** Removes everything (sign-out). */
  clear(): Promise<void>;
}

interface Snapshot {
  records: Record<string, LocalRecord>;
  meta: Record<string, string>;
}

/**
 * In-memory store with optional persistence hooks (e.g. localStorage on web,
 * the Tauri webview's storage on desktop). Writes are debounced.
 */
export function createMemoryStore(opts: { load?: () => string | null; save?: (json: string) => void } = {}): LocalStore {
  let state: Snapshot = { records: {}, meta: {} };
  try {
    const raw = opts.load?.();
    if (raw) state = JSON.parse(raw) as Snapshot;
  } catch {
    state = { records: {}, meta: {} };
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const persist = () => {
    if (!opts.save) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => opts.save!(JSON.stringify(state)), 50);
  };
  const key = (e: string, id: string) => `${e}:${id}`;
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

  return {
    async get(entity, id) {
      const r = state.records[key(entity, id)];
      return r ? (clone(r) as never) : null;
    },
    async list(entity) {
      return Object.values(state.records).filter((r) => r.entity === entity).map(clone) as never;
    },
    async put(record) {
      state.records[key(record.entity, record.id)] = clone(record);
      persist();
    },
    async putMany(records) {
      for (const r of records) state.records[key(r.entity, r.id)] = clone(r);
      persist();
    },
    async listDirty(limit) {
      return Object.values(state.records)
        .filter((r) => r.dirty && !r.rejectedReason)
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
        .slice(0, limit)
        .map(clone);
    },
    async countDirty() {
      return Object.values(state.records).filter((r) => r.dirty).length;
    },
    async getMeta(k) {
      return state.meta[k] ?? null;
    },
    async setMeta(k, v) {
      state.meta[k] = v;
      persist();
    },
    async clear() {
      state = { records: {}, meta: {} };
      if (timer) clearTimeout(timer);
      opts.save?.(JSON.stringify(state));
    },
  };
}
