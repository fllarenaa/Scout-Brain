import { z } from "zod";
import type {
  CollectionData,
  NoteData,
  ProjectData,
  SyncEntity,
  TaskData,
} from "@scout/types";

const isoDate = z.string().datetime({ offset: true });
const nullableIso = isoDate.nullable();
const uuid = z.string().uuid();

export const noteDataSchema = z.object({
  title: z.string().max(500),
  body: z.string().max(2_000_000),
  kind: z.enum(["note", "idea", "voice", "document"]),
  collectionId: uuid.nullable(),
  pinned: z.boolean(),
  tags: z.array(z.string().max(64)).max(100),
  fileId: uuid.nullable(),
}) satisfies z.ZodType<NoteData>;

export const taskDataSchema = z.object({
  title: z.string().min(1).max(500),
  details: z.string().max(100_000),
  status: z.enum(["todo", "doing", "done"]),
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  dueAt: nullableIso,
  remindAt: nullableIso,
  projectId: uuid.nullable(),
  completedAt: nullableIso,
}) satisfies z.ZodType<TaskData>;

export const projectDataSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(20_000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  status: z.enum(["active", "paused", "completed", "archived"]),
  deadline: nullableIso,
}) satisfies z.ZodType<ProjectData>;

export const collectionDataSchema = z.object({
  name: z.string().min(1).max(200),
  icon: z.string().max(32),
}) satisfies z.ZodType<CollectionData>;

export const entityDataSchemas = {
  note: noteDataSchema,
  task: taskDataSchema,
  project: projectDataSchema,
  collection: collectionDataSchema,
} as const satisfies Record<SyncEntity, z.ZodTypeAny>;

export const syncEntitySchema = z.enum(["note", "task", "project", "collection"]);

export const syncMutationSchema = z.object({
  mutationId: uuid,
  entity: syncEntitySchema,
  id: uuid,
  op: z.enum(["upsert", "delete"]),
  baseVersion: z.number().int().nonnegative().nullable(),
  data: z.record(z.string(), z.unknown()).nullable(),
  checksum: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
});

export const syncPushSchema = z.object({
  deviceId: z.string().min(1).max(128),
  mutations: z.array(syncMutationSchema).max(500),
});

export const syncPullQuerySchema = z.object({
  cursor: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

/** Validates `data` for a given entity, returning a typed result. */
export function validateEntityData<E extends SyncEntity>(entity: E, data: unknown) {
  return entityDataSchemas[entity].safeParse(data);
}

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200);

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1).max(100),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const refreshSchema = z.object({ refreshToken: z.string().min(20) });

export const aiProviderSchema = z.enum(["ollama", "gemini", "openrouter", "anthropic", "builtin"]);

export const chatRequestSchema = z.object({
  conversationId: uuid.nullable(),
  message: z.string().trim().min(1).max(20_000),
  noteId: uuid.nullable().optional(),
  provider: aiProviderSchema.nullable().optional(),
  model: z.string().max(200).nullable().optional(),
});

export const settingsPatchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  aiProvider: aiProviderSchema.nullable().optional(),
  aiModel: z.string().max(200).nullable().optional(),
  dailySummary: z.boolean().optional(),
  reminderLeadMinutes: z.number().int().min(0).max(10_080).optional(),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;
export { z };
