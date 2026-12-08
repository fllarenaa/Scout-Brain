import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildMessages, resolveProvider, titleFromQuestion, toSourceRefs, transcribe, transcriptionAvailable } from "@scout/ai-engine";
import { groupTasks, upcomingDeadlines } from "@scout/core";
import type { AIProviderInfo, ChatMessage, ChatStreamEvent, Conversation, Note, Project, SourceRef, Task } from "@scout/types";
import { chatRequestSchema } from "@scout/validation";
import type { AppContext } from "../context";
import { parseBody } from "./util";

interface ConvRow {
  id: string;
  title: string;
  note_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}
interface MsgRow {
  id: string;
  conversation_id: string;
  role: ChatMessage["role"];
  content: string;
  sources: SourceRef[];
  provider: string | null;
  model: string | null;
  created_at: Date | string;
}
const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();
const toConv = (r: ConvRow): Conversation => ({ id: r.id, title: r.title, noteId: r.note_id, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) });
const toMsg = (r: MsgRow): ChatMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  role: r.role,
  content: r.content,
  sources: r.sources ?? [],
  provider: (r.provider as ChatMessage["provider"]) ?? null,
  model: r.model,
  createdAt: iso(r.created_at),
});

export async function aiRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/ai/providers", { preHandler: app.authenticate }, async () => {
    const providers: AIProviderInfo[] = await Promise.all(
      Object.values(ctx.providers).map(async (p) => ({
        id: p.id,
        label: p.label,
        configured: p.configured,
        reachable: p.configured ? await p.ping() : null,
        defaultModel: p.defaultModel,
        models: p.configured ? await p.listModels() : [],
        local: p.local,
      })),
    );
    return { providers };
  });

  app.get("/ai/conversations", { preHandler: app.authenticate }, async (req) => {
    const { rows } = await ctx.db.query<ConvRow>("SELECT * FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 200", [req.userId]);
    return { conversations: rows.map(toConv) };
  });

  app.get<{ Params: { id: string } }>("/ai/conversations/:id/messages", { preHandler: app.authenticate }, async (req, reply) => {
    const own = await ctx.db.query("SELECT 1 FROM conversations WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    if (!own.rows.length) return reply.code(404).send({ error: "Conversation not found" });
    const { rows } = await ctx.db.query<MsgRow>("SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC", [req.params.id]);
    return { messages: rows.map(toMsg) };
  });

  app.delete<{ Params: { id: string } }>("/ai/conversations/:id", { preHandler: app.authenticate }, async (req, reply) => {
    await ctx.db.query("DELETE FROM conversations WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    return reply.code(204).send();
  });

  /** Streams an answer grounded in the user's notes as Server-Sent Events. */
  app.post("/ai/chat", { preHandler: app.authenticate }, async (req, reply) => {
    const body = parseBody(chatRequestSchema, req.body);
    const user = await ctx.auth.getUser(req.userId);
    if (!user) return reply.code(401).send({ error: "Account not found" });

    let conversationId = body.conversationId;
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];
    let noteId = body.noteId ?? null;
    if (conversationId) {
      const c = await ctx.db.query<ConvRow>("SELECT * FROM conversations WHERE id = $1 AND user_id = $2", [conversationId, req.userId]);
      if (!c.rows[0]) return reply.code(404).send({ error: "Conversation not found" });
      noteId ??= c.rows[0].note_id;
      const { rows } = await ctx.db.query<MsgRow>("SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC", [conversationId]);
      history = rows.filter((m) => m.role !== "system").map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    } else {
      conversationId = randomUUID();
      await ctx.db.query("INSERT INTO conversations(id, user_id, title, note_id) VALUES ($1,$2,$3,$4)", [
        conversationId,
        req.userId,
        titleFromQuestion(body.message),
        noteId,
      ]);
    }

    let documentTitle: string | null = null;
    if (noteId) {
      const n = await ctx.sync.getRecord(req.userId, noteId);
      if (!n || n.deleted) return reply.code(404).send({ error: "Document not found" });
      documentTitle = (n as Note).title;
    }

    const passages = await ctx.retrieval.passages(req.userId, body.message, { noteId });
    const sources = toSourceRefs(passages);
    const provider = await resolveProvider(ctx.providers, body.provider ?? user.settings.aiProvider);
    const model = (provider.id === user.settings.aiProvider ? user.settings.aiModel : null) ?? body.model ?? provider.defaultModel;
    const messages = buildMessages({ history, question: body.message, passages, documentTitle });

    await ctx.db.query("INSERT INTO messages(id, conversation_id, role, content) VALUES ($1,$2,'user',$3)", [randomUUID(), conversationId, body.message]);

    const ctrl = new AbortController();
    req.raw.on("close", () => {
      if (!reply.raw.writableEnded) ctrl.abort();
    });
    reply.hijack();
    reply.raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const send = (e: ChatStreamEvent) => reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
    const messageId = randomUUID();
    send({ type: "meta", conversationId, messageId, sources, provider: provider.id, model });

    let text = "";
    try {
      for await (const delta of provider.stream(messages, { model, signal: ctrl.signal })) {
        text += delta;
        send({ type: "delta", text: delta });
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        req.log.warn({ err }, "AI provider failed");
        send({ type: "error", message: (err as Error).message });
      }
    }
    if (text) {
      const { rows } = await ctx.db.query<MsgRow>(
        "INSERT INTO messages(id, conversation_id, role, content, sources, provider, model) VALUES ($1,$2,'assistant',$3,$4,$5,$6) RETURNING *",
        [messageId, conversationId, text, JSON.stringify(sources), provider.id, model],
      );
      await ctx.db.query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conversationId]);
      send({ type: "done", message: toMsg(rows[0]!) });
    }
    reply.raw.end();
  });

  app.post("/ai/transcribe", { preHandler: app.authenticate }, async (req, reply) => {
    if (!transcriptionAvailable(ctx.config.transcription))
      return reply.code(501).send({ error: "Voice transcription isn't configured on this server. Set WHISPER_URL or GEMINI_API_KEY.", code: "NO_TRANSCRIPTION" });
    const part = await req.file();
    if (!part) return reply.code(400).send({ error: "Send an audio file in the 'file' field." });
    const bytes = new Uint8Array(await part.toBuffer());
    const lang = (part.fields.language as { value?: string } | undefined)?.value;
    return transcribe(ctx.config.transcription, { bytes, filename: part.filename, mimeType: part.mimetype, language: lang });
  });

  /** Daily briefing: deterministic task/deadline summary, optionally rewritten by the configured model. */
  app.get<{ Querystring: { ai?: string } }>("/ai/summary", { preHandler: app.authenticate }, async (req) => {
    const [tasks, projects, notes] = await Promise.all([
      ctx.sync.listLive(req.userId, "task") as Promise<Task[]>,
      ctx.sync.listLive(req.userId, "project") as Promise<Project[]>,
      ctx.sync.listLive(req.userId, "note") as Promise<Note[]>,
    ]);
    const g = groupTasks(tasks);
    const deadlines = upcomingDeadlines(tasks, projects, new Date(), 3);
    const recent = notes.filter((n) => Date.now() - Date.parse(n.updatedAt) < 86_400_000).length;
    const facts = [
      g.overdue.length ? `${g.overdue.length} overdue task(s): ${g.overdue.slice(0, 3).map((t) => t.title).join(", ")}` : null,
      g.today.length ? `${g.today.length} task(s) due today: ${g.today.slice(0, 3).map((t) => t.title).join(", ")}` : null,
      deadlines.filter((d) => d.kind === "project").map((d) => `Project "${d.title}" deadline ${d.at.slice(0, 10)}`).join("; ") || null,
      recent ? `${recent} note(s) edited in the last 24h` : null,
    ].filter(Boolean) as string[];
    const plain = facts.length ? facts.join(". ") + "." : "Nothing due. A clear day.";
    if (req.query.ai !== "1") return { summary: plain, provider: "builtin" };
    const user = await ctx.auth.getUser(req.userId);
    const provider = await resolveProvider(ctx.providers, user?.settings.aiProvider);
    if (provider.id === "builtin") return { summary: plain, provider: "builtin" };
    let out = "";
    try {
      for await (const d of provider.stream(
        [
          { role: "system", content: "Write a 2-sentence friendly morning briefing from these facts. No preamble. Same language as the task titles." },
          { role: "user", content: plain },
        ],
        { maxTokens: 200 },
      ))
        out += d;
    } catch {
      return { summary: plain, provider: "builtin" };
    }
    return { summary: out.trim() || plain, provider: provider.id };
  });
}
