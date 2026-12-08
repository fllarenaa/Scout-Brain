/**
 * End-to-end: a real API server (embedded Postgres) with two client devices ("phone" and
 * "desktop") running the shared SyncEngine — the same code path the mobile, web and desktop apps use.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createApiClient, type ApiClient } from "@scout/api-client";
import { noteData, taskData, statusPatch, checksum, uuid } from "@scout/core";
import { createMemoryStore, SyncEngine } from "@scout/sync-engine";
import type { AuthTokens, ChatStreamEvent, Note, Task } from "@scout/types";
import { buildApp } from "../src/app";

let app: FastifyInstance;
let base = "";
let online = true;

/** fetch that can simulate losing connectivity. */
const flakyFetch: typeof fetch = (input, init) => (online ? fetch(input, init) : Promise.reject(new TypeError("Network request failed")));

function device(label: string) {
  let tokens: AuthTokens | null = null;
  const api = createApiClient({
    baseUrl: () => base,
    fetch: flakyFetch,
    tokens: { get: () => tokens, set: (t) => void (tokens = t), clear: () => void (tokens = null) },
  });
  const engine = new SyncEngine({ store: createMemoryStore(), api, deviceId: `${label}-${uuid()}`, deviceLabel: label });
  return { api, engine, label };
}

let phone: ReturnType<typeof device>;
let desktop: ReturnType<typeof device>;
let stranger: ReturnType<typeof device>;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "scout-e2e-"));
  process.env.DATA_DIR = dir;
  process.env.UPLOAD_DIR = join(dir, "uploads");
  process.env.OLLAMA_BASE_URL = "";
  process.env.GEMINI_API_KEY = "";
  process.env.OPENROUTER_API_KEY = "";
  process.env.ANTHROPIC_API_KEY = "";
  process.env.WHISPER_URL = "";
  // Runs on embedded PGlite by default; set TEST_DATABASE_URL to run against a real PostgreSQL.
  const pgUrl = process.env.TEST_DATABASE_URL || null;
  if (pgUrl) {
    const { default: pg } = await import("pg");
    const c = new pg.Client({ connectionString: pgUrl });
    await c.connect();
    await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await c.end();
  }
  app = await buildApp({ memoryDb: !pgUrl, databaseUrl: pgUrl, jwtSecret: new TextEncoder().encode("x".repeat(48)) }, { logger: false });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  phone = device("Phone");
  desktop = device("Desktop");
  stranger = device("Stranger");
});

afterAll(async () => {
  await app?.close();
});

describe("authentication", () => {
  it("registers, signs in on a second device, and both see the same account", async () => {
    const r = await phone.api.auth.register({ email: "Ana@Example.com", password: "correct horse battery", name: "Ana" });
    expect(r.user.email).toBe("ana@example.com");
    await expect(desktop.api.auth.login({ email: "ana@example.com", password: "wrong password" })).rejects.toThrow(/Incorrect/);
    const l = await desktop.api.auth.login({ email: "ana@example.com", password: "correct horse battery" });
    expect(l.user.id).toBe(r.user.id);
    expect((await desktop.api.auth.me()).id).toBe((await phone.api.auth.me()).id);
    await stranger.api.auth.register({ email: "eve@example.com", password: "another password", name: "Eve" });
  });

  it("rejects duplicate registration and unauthenticated access", async () => {
    await expect(stranger.api.auth.register({ email: "ana@example.com", password: "whatever123", name: "X" })).rejects.toThrow(/already exists/);
    const res = await fetch(`${base}/sync/pull`);
    expect(res.status).toBe(401);
  });
});

describe("synchronization", () => {
  it("a note created on the phone appears on the desktop", async () => {
    const n = await phone.engine.create("note", noteData({ title: "Trip ideas", body: "Visit [[Lisbon]] in spring #travel" }));
    await phone.engine.sync();
    await desktop.engine.sync();
    const got = (await desktop.engine.get("note", n.id)) as Note;
    expect(got?.title).toBe("Trip ideas");
    expect(got.version).toBe(1);
    expect(phone.engine.status.pending).toBe(0);
  });

  it("tasks sync both ways, including status updates", async () => {
    const t = await desktop.engine.create("task", taskData({ title: "Book flights", dueAt: new Date(Date.now() + 86_400_000).toISOString() }));
    await desktop.engine.sync();
    await phone.engine.sync();
    await phone.engine.update("task", t.id, statusPatch("done"));
    await phone.engine.sync();
    await desktop.engine.sync();
    const got = (await desktop.engine.get("task", t.id)) as Task;
    expect(got.status).toBe("done");
    expect(got.completedAt).toBeTruthy();
    expect(got.version).toBe(2);
  });

  it("offline changes queue locally and sync when connectivity returns", async () => {
    online = false;
    const a = await phone.engine.create("note", noteData({ title: "Written on the subway", body: "offline thought" }));
    const b = await phone.engine.create("task", taskData({ title: "Offline task" }));
    const st = await phone.engine.sync();
    expect(st.state).toBe("offline");
    expect(st.pending).toBe(2);
    expect(await phone.engine.get("note", a.id)).toBeTruthy(); // readable offline
    phone.engine.stop(); // cancel scheduled backoff retry for determinism
    online = true;
    const st2 = await phone.engine.sync();
    expect(st2.state).toBe("idle");
    expect(st2.pending).toBe(0);
    await desktop.engine.sync();
    expect(await desktop.engine.get("note", a.id)).toBeTruthy();
    expect(await desktop.engine.get("task", b.id)).toBeTruthy();
  });

  it("merges non-overlapping edits from two devices without conflict", async () => {
    const t = await phone.engine.create("task", taskData({ title: "Write report", details: "" }));
    await phone.engine.sync();
    await desktop.engine.sync();
    await phone.engine.update("task", t.id, { title: "Write quarterly report" });
    await desktop.engine.update("task", t.id, { priority: 3 });
    await phone.engine.sync();
    await desktop.engine.sync(); // conflict → three-way merge → re-push
    await phone.engine.sync();
    const p = (await phone.engine.get("task", t.id)) as Task;
    const d = (await desktop.engine.get("task", t.id)) as Task;
    expect(p.title).toBe("Write quarterly report");
    expect(p.priority).toBe(3);
    expect(d).toEqual(p);
    expect((await desktop.engine.conflicts()).length).toBe(0);
  });

  it("never silently overwrites: conflicting edits keep both versions", async () => {
    const n = await phone.engine.create("note", noteData({ title: "Meeting", body: "agenda v1" }));
    await phone.engine.sync();
    await desktop.engine.sync();
    await phone.engine.update("note", n.id, { body: "agenda from phone" });
    await desktop.engine.update("note", n.id, { body: "agenda from desktop" });
    await phone.engine.sync();
    await desktop.engine.sync();
    await phone.engine.sync();
    const notes = (await phone.engine.list("note")) as Note[];
    const bodies = notes.filter((x) => x.title.startsWith("Meeting")).map((x) => x.body).sort();
    expect(bodies).toEqual(["agenda from desktop", "agenda from phone"]);
    const conflicts = await desktop.engine.conflicts();
    expect(conflicts[0]?.kind).toBe("edited-both");
    expect(conflicts[0]?.copyId).toBeTruthy();
    // Both devices converge on the same set of records.
    await desktop.engine.sync();
    const d = ((await desktop.engine.list("note")) as Note[]).map((x) => `${x.id}:${x.body}`).sort();
    const p = ((await phone.engine.list("note")) as Note[]).map((x) => `${x.id}:${x.body}`).sort();
    expect(d).toEqual(p);
  });

  it("edit vs delete keeps the edit", async () => {
    const n = await phone.engine.create("note", noteData({ title: "Keep me", body: "v1" }));
    await phone.engine.sync();
    await desktop.engine.sync();
    await desktop.engine.remove("note", n.id);
    await desktop.engine.sync();
    await phone.engine.update("note", n.id, { body: "v2 important" });
    await phone.engine.sync();
    await desktop.engine.sync();
    expect(((await desktop.engine.get("note", n.id)) as Note)?.body).toBe("v2 important");
  });

  it("deletes propagate", async () => {
    const n = await phone.engine.create("note", noteData({ title: "Temp" }));
    await phone.engine.sync();
    await desktop.engine.sync();
    await desktop.engine.remove("note", n.id);
    await desktop.engine.sync();
    await phone.engine.sync();
    expect(await phone.engine.get("note", n.id)).toBeNull();
  });

  it("retried mutations are idempotent (no duplicates)", async () => {
    const id = uuid();
    const data = noteData({ title: "Once" });
    const m = { mutationId: uuid(), entity: "note" as const, id, op: "upsert" as const, baseVersion: null, data, checksum: checksum(data) };
    const r1 = await phone.api.sync.push({ deviceId: "x", mutations: [m] });
    const r2 = await phone.api.sync.push({ deviceId: "x", mutations: [m] });
    expect(r1.results[0]).toEqual(r2.results[0]);
    expect(r1.results[0]?.status).toBe("applied");
    const page = await phone.api.sync.pull(0, 1000);
    expect(page.changes.filter((c) => c.record.id === id)).toHaveLength(1);
  });

  it("rejects corrupted payloads and invalid data", async () => {
    const data = noteData({ title: "Tampered" });
    const bad = await phone.api.sync.push({
      deviceId: "x",
      mutations: [{ mutationId: uuid(), entity: "note", id: uuid(), op: "upsert", baseVersion: null, data: { ...data, title: "changed" }, checksum: checksum(data) }],
    });
    expect(bad.results[0]).toMatchObject({ status: "rejected", reason: expect.stringMatching(/Checksum/) });
    const invalid = { title: "", details: "", status: "nope" };
    const bad2 = await phone.api.sync.push({
      deviceId: "x",
      mutations: [{ mutationId: uuid(), entity: "task", id: uuid(), op: "upsert", baseVersion: null, data: invalid as never, checksum: checksum(invalid) }],
    });
    expect(bad2.results[0]?.status).toBe("rejected");
  });

  it("isolates accounts", async () => {
    await stranger.engine.sync();
    expect(await stranger.engine.list("note")).toHaveLength(0);
    const [someNote] = (await phone.engine.list("note")) as Note[];
    const data = noteData({ title: "hijack" });
    const r = await stranger.api.sync.push({
      deviceId: "x",
      mutations: [{ mutationId: uuid(), entity: "note", id: someNote!.id, op: "upsert", baseVersion: someNote!.version, data, checksum: checksum(data) }],
    });
    expect(r.results[0]?.status).toBe("rejected");
  });
});

describe("knowledge + AI", () => {
  it("searches across synced notes", async () => {
    await phone.engine.create("note", noteData({ title: "Sourdough recipe", body: "Hydration 75%, levain at 20%, bake at 250C for 40 minutes." }));
    await phone.engine.sync();
    const hits = await desktop.api.search("sourdough bake");
    expect(hits[0]?.title).toBe("Sourdough recipe");
  });

  it("AI chat answers from the shared knowledge base with source references (no model configured)", async () => {
    const events: ChatStreamEvent[] = [];
    const msg = await desktop.api.ai.chat({ conversationId: null, message: "What temperature do I bake the sourdough at?" }, (e) => events.push(e));
    const meta = events.find((e) => e.type === "meta");
    expect(meta && meta.type === "meta" && meta.sources[0]?.title).toBe("Sourdough recipe");
    expect(events.some((e) => e.type === "delta")).toBe(true);
    expect(msg?.content).toMatch(/250C/);
    // Conversation history is shared across devices.
    const convs = await phone.api.ai.conversations();
    expect(convs.some((c) => c.id === msg!.conversationId)).toBe(true);
    const history = await phone.api.ai.messages(msg!.conversationId);
    expect(history.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("uploads a text document, creates a synced note, and answers questions scoped to it", async () => {
    const form = new FormData();
    form.append("file", new Blob(["Warranty: the device is covered for 24 months from purchase."], { type: "text/plain" }), "warranty.txt");
    const up = await phone.api.files.upload(form);
    expect(up.note?.kind).toBe("document");
    await desktop.engine.sync();
    const n = (await desktop.engine.get("note", up.note!.id)) as Note;
    expect(n.body).toMatch(/24 months/);
    const answer = await desktop.api.ai.chat({ conversationId: null, message: "How long is coverage?", noteId: n.id }, () => undefined);
    expect(answer?.sources[0]?.noteId).toBe(n.id);
    const link = await phone.api.files.signedUrl(up.file.id);
    const raw = await fetch(link);
    expect(await raw.text()).toMatch(/Warranty/);
  });

  it("reports provider configuration without exposing keys", async () => {
    const providers = await phone.api.ai.providers();
    expect(providers.map((p) => p.id).sort()).toEqual(["anthropic", "builtin", "gemini", "ollama", "openrouter"]);
    expect(JSON.stringify(providers)).not.toMatch(/apiKey|sk-/);
  });
});

describe("session handling", () => {
  it("refreshes tokens with rotation and rejects reuse", async () => {
    const r = await fetch(`${base}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ana@example.com", password: "correct horse battery" }) });
    const { tokens } = (await r.json()) as { tokens: AuthTokens };
    const r1 = await fetch(`${base}/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
    expect(r1.status).toBe(200);
    const r2 = await fetch(`${base}/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
    expect(r2.status).toBe(401);
  });
});
