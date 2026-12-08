import type { CollectionData, EntityDataMap, NoteData, ProjectData, SyncEntity, TaskData } from "@scout/types";

export const PROJECT_COLORS = ["#5B6CFF", "#16A37F", "#E0812B", "#D64B6A", "#8B5CF6", "#0EA5B7", "#64748B"] as const;

export function noteData(p: Partial<NoteData> = {}): NoteData {
  return { title: "", body: "", kind: "note", collectionId: null, pinned: false, tags: [], fileId: null, ...p };
}
export function taskData(p: Partial<TaskData> & { title: string }): TaskData {
  return { details: "", status: "todo", priority: 0, dueAt: null, remindAt: null, projectId: null, completedAt: null, ...p };
}
export function projectData(p: Partial<ProjectData> & { name: string }): ProjectData {
  return { description: "", color: PROJECT_COLORS[0], status: "active", deadline: null, ...p };
}
export function collectionData(p: Partial<CollectionData> & { name: string }): CollectionData {
  return { icon: "folder", ...p };
}

/** Field names that make up each entity's data (everything except sync meta). */
export const ENTITY_FIELDS: { [E in SyncEntity]: ReadonlyArray<keyof EntityDataMap[E]> } = {
  note: ["title", "body", "kind", "collectionId", "pinned", "tags", "fileId"],
  task: ["title", "details", "status", "priority", "dueAt", "remindAt", "projectId", "completedAt"],
  project: ["name", "description", "color", "status", "deadline"],
  collection: ["name", "icon"],
};

/** Extracts just the data fields from a full record. */
export function pickData<E extends SyncEntity>(entity: E, record: Record<string, unknown>): EntityDataMap[E] {
  const out: Record<string, unknown> = {};
  for (const f of ENTITY_FIELDS[entity] as readonly string[]) out[f] = record[f];
  return out as unknown as EntityDataMap[E];
}

/** Human title of any record. */
export function recordTitle(entity: SyncEntity, r: Record<string, unknown>): string {
  return String((entity === "project" || entity === "collection" ? r.name : r.title) ?? "") || "Untitled";
}
