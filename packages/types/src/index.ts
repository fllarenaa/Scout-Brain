/**
 * Shared domain types for every Scout Brain application.
 * These are the single source of truth for entity shapes and the sync protocol.
 */

export type ISODate = string;
export type UUID = string;

/** Entities that participate in multi-device synchronization. */
export type SyncEntity = "note" | "task" | "project" | "collection";
export const SYNC_ENTITIES: readonly SyncEntity[] = ["note", "task", "project", "collection"] as const;

/** Fields every synchronized record carries. `version` is assigned by the server. */
export interface SyncMeta {
  id: UUID;
  version: number;
  createdAt: ISODate;
  updatedAt: ISODate;
  deleted: boolean;
}

export type NoteKind = "note" | "idea" | "voice" | "document";

export interface NoteData {
  title: string;
  body: string;
  kind: NoteKind;
  collectionId: UUID | null;
  pinned: boolean;
  tags: string[];
  /** Server-side file (PDF, image, audio) this note was created from, if any. */
  fileId: UUID | null;
}
export type Note = SyncMeta & NoteData;

export type TaskStatus = "todo" | "doing" | "done";
export type TaskPriority = 0 | 1 | 2 | 3;

export interface TaskData {
  title: string;
  details: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: ISODate | null;
  remindAt: ISODate | null;
  projectId: UUID | null;
  completedAt: ISODate | null;
}
export type Task = SyncMeta & TaskData;

export type ProjectStatus = "active" | "paused" | "completed" | "archived";

export interface ProjectData {
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  deadline: ISODate | null;
}
export type Project = SyncMeta & ProjectData;

export interface CollectionData {
  name: string;
  icon: string;
}
export type Collection = SyncMeta & CollectionData;

export interface EntityDataMap {
  note: NoteData;
  task: TaskData;
  project: ProjectData;
  collection: CollectionData;
}
export interface EntityMap {
  note: Note;
  task: Task;
  project: Project;
  collection: Collection;
}
export type AnyRecord = EntityMap[SyncEntity];

/* ------------------------------------------------------------------ */
/* Sync protocol                                                       */
/* ------------------------------------------------------------------ */

export interface SyncMutation<E extends SyncEntity = SyncEntity> {
  /** Client-generated id. Retrying the same mutation is idempotent. */
  mutationId: UUID;
  entity: E;
  id: UUID;
  op: "upsert" | "delete";
  /** Server version this change was based on; null when the client believes the record is new. */
  baseVersion: number | null;
  data: EntityDataMap[E] | null;
  /** sha256 of canonical JSON of `data` — lets the server detect corruption in transit. */
  checksum: string | null;
}

export interface SyncPushRequest {
  deviceId: string;
  mutations: SyncMutation[];
}

export type SyncMutationResult =
  | { mutationId: UUID; status: "applied"; record: AnyRecord }
  | { mutationId: UUID; status: "conflict"; record: AnyRecord }
  | { mutationId: UUID; status: "rejected"; reason: string };

export interface SyncPushResponse {
  results: SyncMutationResult[];
}

export interface SyncChange {
  entity: SyncEntity;
  record: AnyRecord;
  seq: number;
  /** sha256 of canonical JSON of the record's data fields (null for tombstones). */
  checksum: string | null;
}

export interface SyncPullResponse {
  changes: SyncChange[];
  cursor: number;
  hasMore: boolean;
}

export type SyncState = "idle" | "syncing" | "offline" | "error";

export interface SyncStatus {
  state: SyncState;
  pending: number;
  lastSyncedAt: ISODate | null;
  lastError: string | null;
  conflicts: number;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */

export interface User {
  id: UUID;
  email: string;
  name: string;
  createdAt: ISODate;
  settings: UserSettings;
}

export interface UserSettings {
  aiProvider: AIProviderId | null;
  aiModel: string | null;
  dailySummary: boolean;
  reminderLeadMinutes: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
}

export interface AuthResponse {
  user: User;
  tokens: AuthTokens;
}

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

export type AIProviderId = "ollama" | "gemini" | "openrouter" | "anthropic" | "builtin";

export interface AIProviderInfo {
  id: AIProviderId;
  label: string;
  configured: boolean;
  reachable: boolean | null;
  defaultModel: string;
  models: string[];
  local: boolean;
}

export interface SourceRef {
  /** Number used for inline citations, e.g. [1]. */
  index: number;
  noteId: UUID;
  title: string;
  snippet: string;
}

export type ChatRole = "user" | "assistant" | "system";

export interface ChatMessage {
  id: UUID;
  conversationId: UUID;
  role: ChatRole;
  content: string;
  sources: SourceRef[];
  provider: AIProviderId | null;
  model: string | null;
  createdAt: ISODate;
}

export interface Conversation {
  id: UUID;
  title: string;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** Optional: a note (e.g. an uploaded document) the conversation is scoped to. */
  noteId: UUID | null;
}

export interface ChatRequest {
  conversationId: UUID | null;
  message: string;
  /** Restrict retrieval to this note (ask questions about a document). */
  noteId?: UUID | null;
  provider?: AIProviderId | null;
  model?: string | null;
}

/** Server-sent events emitted by POST /ai/chat. */
export type ChatStreamEvent =
  | { type: "meta"; conversationId: UUID; messageId: UUID; sources: SourceRef[]; provider: AIProviderId; model: string }
  | { type: "delta"; text: string }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; message: string };

/* ------------------------------------------------------------------ */
/* Files & search                                                      */
/* ------------------------------------------------------------------ */

export interface FileRecord {
  id: UUID;
  filename: string;
  mimeType: string;
  size: number;
  extractedText: string | null;
  noteId: UUID | null;
  createdAt: ISODate;
}

export interface UploadResponse {
  file: FileRecord;
  note: Note | null;
}

export interface SearchHit {
  entity: "note" | "task" | "project";
  id: UUID;
  title: string;
  snippet: string;
  score: number;
}

export interface TranscriptionResponse {
  text: string;
  provider: string;
}

export interface HealthResponse {
  ok: boolean;
  version: string;
  database: "postgres" | "pglite";
  ai: AIProviderInfo[];
  transcription: boolean;
  ocr: boolean;
}
