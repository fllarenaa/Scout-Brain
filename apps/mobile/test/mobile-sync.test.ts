/**
 * Runs the real mobile SQLite store (apps/mobile/src/lib/sqlite-store.ts) through the shared
 * SyncEngine against a real API server, together with a "desktop" client.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApiClient } from "@scout/api-client";
import { noteData, taskData, uuid } from "@scout/core";
import { createMemoryStore, SyncEngine, type LocalStore } from "@scout/sync-engine";
import type { AuthTokens, Note, Task } from "@scout/types";
import { buildApp } from "../../api/src/app";
import { openSqliteStore } from "../src/lib/sqlite-store";

let app: Awaited<ReturnType<typeof buildApp>>;
let base = "";
let online = true;
const net: typeof fetch = (i, init) => (online ? fetch(i, init) : Promise.reject(new TypeError("Network request failed")));
const dir = mkdtempSync(join(tmpdir(), "scout-mobile-"));

function client(store: LocalStore, label: string) {
  let tokens: AuthTokens | null = null;
  const api = createApiClient({ baseUrl: () => base, fetch: net, tokens: { get: () => tokens, set: (t) => void (tokens = t), clear: () => void (tokens = null) } });
  return { api, engine: new SyncEngine({ store, api, deviceId: `${label}-${uuid()}`, deviceLabel: label }) };
}

beforeAll(async () => {
  process.env.DATA_DIR = dir;
  process.env.UPLOAD_DIR = join(dir, "up");
  process.env.OLLAMA_BASE_URL = "";
  app = await buildApp({ memoryDb: true, jwtSecret: new TextEncoder().encode("m".repeat(48)) }, { logger: false });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const a = app.server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
afterAll(async () => app?.close());

it("phone (SQLite) ↔ desktop: offline edits persist across restarts and sync", async () => {
  const dbPath = join(dir, "phone.db");
  let phone = client(await openSqliteStore(dbPath), "Android");
  const desktop = client(createMemoryStore(), "Desktop");
  await phone.api.auth.register({ email: "m@example.com", password: "password123", name: "M" });
  await desktop.api.auth.login({ email: "m@example.com", password: "password123" });

  // Created on desktop, arrives on phone.
  const plan = await desktop.engine.create("note", noteData({ title: "Plan", body: "draft" }));
  await desktop.engine.sync();
  await phone.engine.sync();
  expect(((await phone.engine.get("note", plan.id)) as Note).body).toBe("draft");

  // Phone goes offline, edits and creates.
  online = false;
  await phone.engine.update("note", plan.id, { body: "edited on the train" });
  const task = await phone.engine.create("task", taskData({ title: "Call mom" }));
  expect((await phone.engine.sync()).state).toBe("offline");
  phone.engine.stop();

  // App is killed and relaunched: the queue survives in SQLite.
  online = true;
  const relaunched = client(await openSqliteStore(dbPath), "Android");
  await relaunched.api.auth.login({ email: "m@example.com", password: "password123" });
  phone = relaunched;
  expect(await phone.engine.list("task")).toHaveLength(1);
  const st = await phone.engine.sync();
  expect(st.pending).toBe(0);

  await desktop.engine.sync();
  expect(((await desktop.engine.get("note", plan.id)) as Note).body).toBe("edited on the train");
  expect(((await desktop.engine.get("task", task.id)) as Task).title).toBe("Call mom");

  // Concurrent conflicting edit: neither version is lost.
  await desktop.engine.update("note", plan.id, { body: "desktop version" });
  await phone.engine.update("note", plan.id, { body: "phone version" });
  await desktop.engine.sync();
  await phone.engine.sync();
  await desktop.engine.sync();
  const bodies = ((await desktop.engine.list("note")) as Note[]).map((n) => n.body).sort();
  expect(bodies).toEqual(["desktop version", "phone version"]);
});
