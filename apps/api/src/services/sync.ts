import { checksum, pickData } from "@scout/core";
import type { AnyRecord, SyncChange, SyncEntity, SyncMutation, SyncMutationResult, SyncPullResponse } from "@scout/types";
import { validateEntityData } from "@scout/validation";
import type { Db, Queryable } from "../db";

interface RecordRow {
  id: string;
  user_id: string;
  entity: SyncEntity;
  data: Record<string, unknown>;
  version: number;
  seq: number;
  deleted: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();

export function rowToRecord(r: RecordRow): AnyRecord {
  return {
    ...(r.data as object),
    id: r.id,
    version: Number(r.version),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    deleted: r.deleted,
  } as AnyRecord;
}

/**
 * Server half of the sync protocol.
 *
 * Optimistic concurrency: each mutation states the version it was based on. If the stored
 * version differs, nothing is written and the current server record is returned as a conflict;
 * the client merges and retries. Every write takes a fresh value from `sync_seq`, which is the
 * cursor clients use for incremental pulls.
 */
export class SyncService {
  constructor(private db: Db) {}

  async push(userId: string, deviceId: string, mutations: SyncMutation[]): Promise<SyncMutationResult[]> {
    const results: SyncMutationResult[] = [];
    for (const m of mutations) {
      // One transaction per mutation: a bad mutation never blocks the rest of the batch.
      results.push(await this.db.tx((q) => this.applyOne(q, userId, deviceId, m)));
    }
    return results;
  }

  private async applyOne(q: Queryable, userId: string, deviceId: string, m: SyncMutation): Promise<SyncMutationResult> {
    const prior = await q.query<{ result: SyncMutationResult; user_id: string }>(
      "SELECT result, user_id FROM applied_mutations WHERE mutation_id = $1",
      [m.mutationId],
    );
    if (prior.rows[0]) {
      if (prior.rows[0].user_id !== userId) return { mutationId: m.mutationId, status: "rejected", reason: "Mutation id already used" };
      return prior.rows[0].result; // idempotent replay
    }

    const result = await this.decide(q, userId, deviceId, m);
    // Only record terminal outcomes; conflicts must be retried with a new base version.
    if (result.status !== "conflict") {
      await q.query("INSERT INTO applied_mutations(mutation_id, user_id, result) VALUES ($1,$2,$3)", [
        m.mutationId,
        userId,
        JSON.stringify(result),
      ]);
    }
    return result;
  }

  private async decide(q: Queryable, userId: string, deviceId: string, m: SyncMutation): Promise<SyncMutationResult> {
    const reject = (reason: string): SyncMutationResult => ({ mutationId: m.mutationId, status: "rejected", reason });

    let data: Record<string, unknown> | null = null;
    if (m.op === "upsert") {
      if (!m.data) return reject("Missing data");
      if (!m.checksum || checksum(m.data) !== m.checksum) return reject("Checksum mismatch — data was altered in transit");
      const parsed = validateEntityData(m.entity, m.data);
      if (!parsed.success) return reject(`Invalid ${m.entity}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
      data = parsed.data as Record<string, unknown>;
    }

    const { rows } = await q.query<RecordRow>("SELECT * FROM records WHERE id = $1 FOR UPDATE", [m.id]);
    const current = rows[0];
    if (current && current.user_id !== userId) return reject("Record belongs to another account");
    if (current && current.entity !== m.entity) return reject("Entity type mismatch");

    if (!current) {
      if (m.op === "delete") {
        // Deleting something the server never saw: store a tombstone so other devices agree.
        const r = await this.write(q, null, userId, deviceId, m.entity, m.id, {}, true);
        return { mutationId: m.mutationId, status: "applied", record: r };
      }
      const r = await this.write(q, null, userId, deviceId, m.entity, m.id, data!, false);
      return { mutationId: m.mutationId, status: "applied", record: r };
    }

    if (m.baseVersion !== Number(current.version)) {
      return { mutationId: m.mutationId, status: "conflict", record: rowToRecord(current) };
    }

    if (m.op === "delete") {
      const r = await this.write(q, current, userId, deviceId, m.entity, m.id, current.data, true);
      return { mutationId: m.mutationId, status: "applied", record: r };
    }
    const r = await this.write(q, current, userId, deviceId, m.entity, m.id, data!, false);
    return { mutationId: m.mutationId, status: "applied", record: r };
  }

  private async write(
    q: Queryable,
    current: RecordRow | null,
    userId: string,
    deviceId: string,
    entity: SyncEntity,
    id: string,
    data: Record<string, unknown>,
    deleted: boolean,
  ): Promise<AnyRecord> {
    const sum = deleted ? null : checksum(data);
    const sql = current
      ? `UPDATE records SET data = $3, version = version + 1, seq = nextval('sync_seq'), deleted = $4, checksum = $5,
           updated_at = now(), updated_by = $6 WHERE id = $1 AND user_id = $2 RETURNING *`
      : `INSERT INTO records(id, user_id, entity, data, version, seq, deleted, checksum, updated_by)
           VALUES ($1, $2, $7, $3, 1, nextval('sync_seq'), $4, $5, $6) RETURNING *`;
    const params = current
      ? [id, userId, JSON.stringify(data), deleted, sum, deviceId]
      : [id, userId, JSON.stringify(data), deleted, sum, deviceId, entity];
    const { rows } = await q.query<RecordRow>(sql, params);
    return rowToRecord(rows[0]!);
  }

  async pull(userId: string, cursor: number, limit: number): Promise<SyncPullResponse> {
    const { rows } = await this.db.query<RecordRow>(
      "SELECT * FROM records WHERE user_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3",
      [userId, cursor, limit + 1],
    );
    const page = rows.slice(0, limit);
    const changes: SyncChange[] = page.map((r) => {
      const record = rowToRecord(r);
      return {
        entity: r.entity,
        record,
        seq: Number(r.seq),
        checksum: r.deleted ? null : checksum(pickData(r.entity, record as never)),
      };
    });
    return { changes, cursor: page.length ? Number(page[page.length - 1]!.seq) : cursor, hasMore: rows.length > limit };
  }

  /** Server-originated create (e.g. a note generated from an uploaded document). Syncs like any other change. */
  async createRecord(userId: string, entity: SyncEntity, id: string, data: Record<string, unknown>): Promise<AnyRecord> {
    const parsed = validateEntityData(entity, data);
    if (!parsed.success) throw new Error(parsed.error.message);
    return this.db.tx((q) => this.write(q, null, userId, "server", entity, id, parsed.data as Record<string, unknown>, false));
  }

  async listLive(userId: string, entity: SyncEntity): Promise<AnyRecord[]> {
    const { rows } = await this.db.query<RecordRow>("SELECT * FROM records WHERE user_id = $1 AND entity = $2 AND NOT deleted", [userId, entity]);
    return rows.map(rowToRecord);
  }

  async getRecord(userId: string, id: string): Promise<AnyRecord | null> {
    const { rows } = await this.db.query<RecordRow>("SELECT * FROM records WHERE user_id = $1 AND id = $2", [userId, id]);
    return rows[0] ? rowToRecord(rows[0]) : null;
  }
}
