import { checksum, deepEqual, nowIso, pickData, recordTitle, uuid } from "@scout/core";
import { ApiError, isRetryable, NetworkError, type ApiClient } from "@scout/api-client";
import type {
  AnyRecord,
  EntityDataMap,
  EntityMap,
  SyncChange,
  SyncEntity,
  SyncMutation,
  SyncMutationResult,
  SyncStatus,
} from "@scout/types";
import { conflictCopyData, merge3 } from "./merge";
import type { LocalRecord, LocalStore } from "./store";

export interface ConflictNotice {
  id: string;
  at: string;
  entity: SyncEntity;
  recordId: string;
  title: string;
  /** Id of the duplicate that holds this device's version, when one was created. */
  copyId: string | null;
  kind: "edited-both" | "deleted-remotely" | "deleted-locally" | "rejected";
  fields: string[];
  detail: string;
}

export interface SyncEngineOptions {
  store: LocalStore;
  api: Pick<ApiClient, "sync">;
  deviceId: string;
  /** Shown in conflict-copy titles, e.g. "Pixel 8" or "Web". */
  deviceLabel: string;
  batchSize?: number;
  /** Optional hook to observe errors (logging). */
  onError?: (err: unknown) => void;
}

type Listener = () => void;

const CURSOR_KEY = "sync.cursor";
const LAST_SYNC_KEY = "sync.lastSyncedAt";
const CONFLICTS_KEY = "sync.conflicts";

export function toEntity<E extends SyncEntity>(r: LocalRecord<E>): EntityMap[E] {
  return { ...r.data, id: r.id, version: r.version, createdAt: r.createdAt, updatedAt: r.updatedAt, deleted: r.deleted } as unknown as EntityMap[E];
}

/**
 * Offline-first sync engine shared by every Scout Brain client.
 *
 * Writes always go to the local store first and are marked dirty. `sync()` pushes dirty records
 * (idempotent per mutationId, checksummed), resolves conflicts with a three-way merge that never
 * discards a newer edit, then pulls server changes incrementally from a cursor.
 */
export class SyncEngine {
  private readonly store: LocalStore;
  private readonly opts: SyncEngineOptions;
  private listeners = new Set<Listener>();
  private dataListeners = new Set<(entities: Set<SyncEntity>) => void>();
  private running: Promise<SyncStatus> | null = null;
  private rerun = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private failures = 0;
  private stopped = true;
  private _status: SyncStatus = { state: "idle", pending: 0, lastSyncedAt: null, lastError: null, conflicts: 0 };

  constructor(opts: SyncEngineOptions) {
    this.opts = opts;
    this.store = opts.store;
    void this.refreshStatus();
  }

  /* ------------------------------ status ------------------------------ */

  get status(): SyncStatus {
    return this._status;
  }

  /** Subscribe to status changes. Returns an unsubscribe function. */
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Subscribe to local data changes (from edits or from sync). */
  onData(fn: (entities: Set<SyncEntity>) => void): () => void {
    this.dataListeners.add(fn);
    return () => this.dataListeners.delete(fn);
  }

  private setStatus(patch: Partial<SyncStatus>) {
    this._status = { ...this._status, ...patch };
    for (const l of this.listeners) l();
  }

  private emitData(entities: Iterable<SyncEntity>) {
    const set = new Set(entities);
    if (set.size) for (const l of this.dataListeners) l(set);
  }

  private async refreshStatus() {
    const [pending, last, conflicts] = await Promise.all([
      this.store.countDirty(),
      this.store.getMeta(LAST_SYNC_KEY),
      this.conflicts(),
    ]);
    this.setStatus({ pending, lastSyncedAt: last, conflicts: conflicts.length });
  }

  /* ------------------------------ local CRUD ------------------------------ */

  async list<E extends SyncEntity>(entity: E, opts: { includeDeleted?: boolean } = {}): Promise<EntityMap[E][]> {
    const rows = await this.store.list(entity);
    return rows.filter((r) => opts.includeDeleted || !r.deleted).map((r) => toEntity(r));
  }

  async get<E extends SyncEntity>(entity: E, id: string): Promise<EntityMap[E] | null> {
    const r = await this.store.get(entity, id);
    return r && !r.deleted ? toEntity(r) : null;
  }

  async create<E extends SyncEntity>(entity: E, data: EntityDataMap[E], id: string = uuid()): Promise<EntityMap[E]> {
    const now = nowIso();
    const rec: LocalRecord<E> = {
      entity,
      id,
      data,
      version: 0,
      base: null,
      deleted: false,
      createdAt: now,
      updatedAt: now,
      dirty: true,
      rev: 1,
      mutationId: null,
      rejectedReason: null,
    };
    await this.store.put(rec as LocalRecord);
    await this.afterLocalWrite(entity);
    return toEntity(rec);
  }

  async update<E extends SyncEntity>(entity: E, id: string, patch: Partial<EntityDataMap[E]>): Promise<EntityMap[E]> {
    const rec = await this.store.get(entity, id);
    if (!rec || rec.deleted) throw new Error(`${entity} ${id} not found`);
    const next = { ...rec.data, ...patch };
    if (deepEqual(next, rec.data)) return toEntity(rec);
    const updated: LocalRecord<E> = {
      ...rec,
      data: next,
      updatedAt: nowIso(),
      dirty: true,
      rev: rec.rev + 1,
      mutationId: null,
      rejectedReason: null,
    };
    await this.store.put(updated as LocalRecord);
    await this.afterLocalWrite(entity);
    return toEntity(updated);
  }

  async remove(entity: SyncEntity, id: string): Promise<void> {
    const rec = await this.store.get(entity, id);
    if (!rec || rec.deleted) return;
    await this.store.put({ ...rec, deleted: true, updatedAt: nowIso(), dirty: true, rev: rec.rev + 1, mutationId: null, rejectedReason: null });
    await this.afterLocalWrite(entity);
  }

  private async afterLocalWrite(entity: SyncEntity) {
    this.emitData([entity]);
    await this.refreshStatus();
    if (!this.stopped) this.schedule(400);
  }

  /* ------------------------------ conflicts ------------------------------ */

  async conflicts(): Promise<ConflictNotice[]> {
    const raw = await this.store.getMeta(CONFLICTS_KEY);
    try {
      return raw ? (JSON.parse(raw) as ConflictNotice[]) : [];
    } catch {
      return [];
    }
  }

  async dismissConflict(id: string): Promise<void> {
    const list = (await this.conflicts()).filter((c) => c.id !== id);
    await this.store.setMeta(CONFLICTS_KEY, JSON.stringify(list));
    this.setStatus({ conflicts: list.length });
  }

  private async addConflict(n: Omit<ConflictNotice, "id" | "at">) {
    const list = await this.conflicts();
    list.unshift({ ...n, id: uuid(), at: nowIso() });
    await this.store.setMeta(CONFLICTS_KEY, JSON.stringify(list.slice(0, 200)));
  }

  /* ------------------------------ scheduling ------------------------------ */

  /** Starts background sync: periodic pulls and debounced pushes after local edits. */
  start(intervalMs = 30_000) {
    this.stopped = false;
    if (this.interval) clearInterval(this.interval);
    this.interval = setInterval(() => void this.sync(), intervalMs);
    this.schedule(0);
  }

  stop() {
    this.stopped = true;
    if (this.interval) clearInterval(this.interval);
    if (this.timer) clearTimeout(this.timer);
    this.interval = null;
    this.timer = null;
  }

  /** Call when connectivity returns (NetInfo / `online` event). */
  notifyOnline() {
    this.failures = 0;
    if (!this.stopped) this.schedule(0);
  }

  notifyOffline() {
    this.setStatus({ state: "offline" });
  }

  private schedule(delay: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync();
    }, delay);
  }

  /* ------------------------------ sync ------------------------------ */

  /** Runs one full sync (push → pull → push of any merge results). Concurrent calls coalesce. */
  sync(): Promise<SyncStatus> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = (async () => {
      this.setStatus({ state: "syncing", lastError: null });
      try {
        do {
          this.rerun = false;
          for (let round = 0; round < 3; round++) {
            const pushed = await this.push();
            const pulled = await this.pull();
            if (!pushed && !pulled && (await this.store.countDirty()) === 0) break;
            if ((await this.store.listDirty(1)).length === 0) break;
          }
        } while (this.rerun);
        const at = nowIso();
        await this.store.setMeta(LAST_SYNC_KEY, at);
        this.failures = 0;
        await this.refreshStatus();
        this.setStatus({ state: "idle", lastSyncedAt: at });
      } catch (err) {
        this.opts.onError?.(err);
        await this.refreshStatus();
        const offline = err instanceof NetworkError;
        this.setStatus({ state: offline ? "offline" : "error", lastError: describe(err) });
        if (isRetryable(err) && !this.stopped) {
          this.failures++;
          // Exponential backoff with jitter: 2s, 4s, 8s … capped at 60s.
          const delay = Math.min(60_000, 1000 * 2 ** this.failures) * (0.75 + Math.random() * 0.5);
          this.schedule(delay);
        }
      } finally {
        this.running = null;
      }
      return this._status;
    })();
    return this.running;
  }

  /** Pushes dirty records. Returns true if anything was sent. */
  private async push(): Promise<boolean> {
    const size = this.opts.batchSize ?? 100;
    let sentAny = false;
    const touched = new Set<SyncEntity>();
    for (let guard = 0; guard < 50; guard++) {
      const dirty = await this.store.listDirty(size);
      if (!dirty.length) break;
      // Assign and persist mutation ids before sending so retries are idempotent.
      const prepared: Array<{ rec: LocalRecord; m: SyncMutation }> = [];
      for (const rec of dirty) {
        if (!rec.mutationId) {
          rec.mutationId = uuid();
          await this.store.put(rec);
        }
        const data = rec.deleted ? null : rec.data;
        prepared.push({
          rec,
          m: {
            mutationId: rec.mutationId,
            entity: rec.entity,
            id: rec.id,
            op: rec.deleted ? "delete" : "upsert",
            baseVersion: rec.version > 0 ? rec.version : null,
            data,
            checksum: data ? checksum(data) : null,
          },
        });
      }
      const { results } = await this.opts.api.sync.push({ deviceId: this.opts.deviceId, mutations: prepared.map((p) => p.m) });
      sentAny = true;
      const byId = new Map(results.map((r) => [r.mutationId, r]));
      let progressed = false;
      for (const { rec, m } of prepared) {
        const res = byId.get(m.mutationId);
        if (!res) continue;
        touched.add(rec.entity);
        if (await this.applyResult(rec, res)) progressed = true;
      }
      if (!progressed) break;
    }
    this.emitData(touched);
    return sentAny;
  }

  /** Applies one push result. Returns true if the record left the dirty queue or was rebased. */
  private async applyResult(sent: LocalRecord, res: SyncMutationResult): Promise<boolean> {
    const current = (await this.store.get(sent.entity, sent.id)) ?? sent;
    if (res.status === "applied") {
      const server = res.record;
      const serverData = pickData(sent.entity, server as never);
      if (current.rev === sent.rev) {
        await this.store.put({
          ...current,
          data: server.deleted ? current.data : serverData,
          base: serverData,
          version: server.version,
          deleted: server.deleted,
          updatedAt: server.updatedAt,
          createdAt: server.createdAt,
          dirty: false,
          mutationId: null,
          rejectedReason: null,
        });
      } else {
        // Edited again while the push was in flight: rebase onto the acknowledged version.
        await this.store.put({ ...current, base: serverData, version: server.version, mutationId: null });
      }
      return true;
    }
    if (res.status === "conflict") {
      await this.resolveConflict(current, res.record);
      return true;
    }
    // Rejected: keep the local data (never lose it) but stop retrying until the user edits again.
    await this.store.put({ ...current, rejectedReason: res.reason, mutationId: null });
    await this.addConflict({
      entity: current.entity,
      recordId: current.id,
      title: recordTitle(current.entity, current.data as never),
      copyId: null,
      kind: "rejected",
      fields: [],
      detail: res.reason,
    });
    return true;
  }

  /**
   * Reconciles a local record with a newer server record. Never silently drops a newer edit:
   * a field edited differently on both sides keeps the server value in place and the local
   * version is preserved as a "conflict copy" record that also syncs to all devices.
   */
  private async resolveConflict(local: LocalRecord, server: AnyRecord): Promise<void> {
    const entity = local.entity;
    const serverData = pickData(entity, server as never);
    const title = recordTitle(entity, (local.deleted ? serverData : local.data) as never);

    if (server.deleted && local.deleted) {
      await this.store.put({ ...local, version: server.version, base: serverData, dirty: false, mutationId: null });
      return;
    }
    if (server.deleted && !local.deleted) {
      // Edited here, deleted elsewhere → keep the edit (resurrect), re-push on top of the tombstone.
      await this.store.put({ ...local, version: server.version, base: serverData, dirty: true, mutationId: null, rev: local.rev + 1 });
      await this.addConflict({ entity, recordId: local.id, title, copyId: null, kind: "deleted-remotely", fields: [], detail: "Deleted on another device but edited here — your edit was kept." });
      return;
    }
    if (local.deleted && !server.deleted) {
      // Deleted here, edited elsewhere → keep the newer edit, cancel the delete.
      await this.store.put({ ...local, data: serverData, base: serverData, version: server.version, deleted: false, updatedAt: server.updatedAt, dirty: false, mutationId: null });
      await this.addConflict({ entity, recordId: local.id, title, copyId: null, kind: "deleted-locally", fields: [], detail: "Deleted here but edited on another device — the edited version was restored." });
      return;
    }

    const { merged, conflicts } = merge3(local.base, local.data, serverData);
    let copyId: string | null = null;
    if (conflicts.length) {
      copyId = uuid();
      const now = nowIso();
      await this.store.put({
        entity,
        id: copyId,
        data: conflictCopyData(entity, local.data, this.opts.deviceLabel),
        version: 0,
        base: null,
        deleted: false,
        createdAt: now,
        updatedAt: now,
        dirty: true,
        rev: 1,
        mutationId: null,
        rejectedReason: null,
      } as LocalRecord);
      await this.addConflict({
        entity,
        recordId: local.id,
        title,
        copyId,
        kind: "edited-both",
        fields: conflicts,
        detail: `Edited on two devices (${conflicts.join(", ")}). The other device's version is kept; yours was saved as a conflict copy.`,
      });
    }
    const stillDiffers = !deepEqual(merged, serverData);
    await this.store.put({
      ...local,
      data: merged,
      base: serverData,
      version: server.version,
      updatedAt: stillDiffers ? nowIso() : server.updatedAt,
      dirty: stillDiffers,
      rev: local.rev + 1,
      mutationId: null,
      rejectedReason: null,
    });
  }

  /** Pulls server changes since the stored cursor. Returns true if any arrived. */
  private async pull(): Promise<boolean> {
    let cursor = Number((await this.store.getMeta(CURSOR_KEY)) ?? 0);
    let any = false;
    const touched = new Set<SyncEntity>();
    for (let guard = 0; guard < 1000; guard++) {
      const page = await this.opts.api.sync.pull(cursor, this.opts.batchSize ? this.opts.batchSize * 5 : 500);
      // Integrity check before touching local data: a corrupted page is retried, never applied.
      for (const ch of page.changes) {
        const data = pickData(ch.entity, ch.record as never);
        const expected = ch.record.deleted ? null : checksum(data);
        if (ch.checksum !== expected) throw new IntegrityError(`Checksum mismatch for ${ch.entity} ${ch.record.id}`);
      }
      for (const ch of page.changes) {
        touched.add(ch.entity);
        await this.applyRemote(ch);
      }
      any ||= page.changes.length > 0;
      cursor = page.cursor;
      await this.store.setMeta(CURSOR_KEY, String(cursor));
      if (!page.hasMore) break;
    }
    this.emitData(touched);
    return any;
  }

  private async applyRemote(ch: SyncChange): Promise<void> {
    const server = ch.record;
    const serverData = pickData(ch.entity, server as never);
    const local = await this.store.get(ch.entity, server.id);
    const clean = (): LocalRecord => ({
      entity: ch.entity,
      id: server.id,
      data: serverData,
      base: serverData,
      version: server.version,
      deleted: server.deleted,
      createdAt: server.createdAt,
      updatedAt: server.updatedAt,
      dirty: false,
      rev: (local?.rev ?? 0) + 1,
      mutationId: null,
      rejectedReason: null,
    });
    if (!local) return this.store.put(clean());
    if (server.version <= local.version) return; // already have it (likely our own echo)
    if (!local.dirty) return this.store.put(clean());
    await this.resolveConflict(local, server);
  }

  /** Clears all local data (sign-out). */
  async reset(): Promise<void> {
    this.stop();
    await this.store.clear();
    this._status = { state: "idle", pending: 0, lastSyncedAt: null, lastError: null, conflicts: 0 };
    for (const l of this.listeners) l();
    this.emitData(["note", "task", "project", "collection"]);
  }
}

export class IntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegrityError";
  }
}

function describe(err: unknown): string {
  if (err instanceof NetworkError) return "Offline — changes are saved on this device and will sync automatically.";
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
