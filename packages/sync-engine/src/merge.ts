import { deepEqual } from "@scout/core";
import type { EntityDataMap, SyncEntity } from "@scout/types";

export interface MergeResult<T> {
  /** Merged data. For fields changed on both sides to different values, the server value is used. */
  merged: T;
  /** Fields that changed differently on both sides (true conflicts). */
  conflicts: string[];
}

/**
 * Field-level three-way merge.
 *  - changed only locally  → keep local
 *  - changed only remotely → take remote
 *  - changed on both sides to the same value → fine
 *  - changed on both sides differently → conflict (remote kept in `merged`, caller preserves local copy)
 * Array fields (tags) are merged as sets when both sides changed them.
 * With no base (record created on two devices with the same id — practically impossible with UUIDs)
 * every differing field is a conflict.
 */
export function merge3<T extends object>(base: T | null, local: T, remote: T): MergeResult<T> {
  const merged = { ...remote } as Record<string, unknown>;
  const conflicts: string[] = [];
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const k of keys) {
    const l = (local as Record<string, unknown>)[k];
    const r = (remote as Record<string, unknown>)[k];
    if (deepEqual(l, r)) continue;
    const b = base ? (base as Record<string, unknown>)[k] : undefined;
    const localChanged = !base || !deepEqual(l, b);
    const remoteChanged = !base || !deepEqual(r, b);
    if (localChanged && !remoteChanged) merged[k] = l;
    else if (!localChanged && remoteChanged) merged[k] = r;
    else if (Array.isArray(l) && Array.isArray(r)) {
      // Set-merge: union of both, minus items either side removed from base.
      const baseArr = Array.isArray(b) ? (b as unknown[]) : [];
      const removed = new Set(baseArr.filter((x) => !l.includes(x) || !r.includes(x)).map(String));
      merged[k] = [...new Set([...r, ...l].map(String))].filter((x) => !removed.has(x));
    } else conflicts.push(k);
  }
  return { merged: merged as T, conflicts };
}

/** Data for the duplicate that preserves the losing local version of a conflicted record. */
export function conflictCopyData<E extends SyncEntity>(entity: E, local: EntityDataMap[E], deviceLabel: string): EntityDataMap[E] {
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const suffix = ` (conflict copy · ${deviceLabel} · ${stamp})`;
  const copy = { ...local } as Record<string, unknown>;
  if (entity === "note" || entity === "task") copy.title = `${String(copy.title || "Untitled")}${suffix}`;
  else copy.name = `${String(copy.name || "Untitled")}${suffix}`;
  return copy as unknown as EntityDataMap[E];
}
