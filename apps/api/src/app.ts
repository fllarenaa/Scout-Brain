import { existsSync } from "node:fs";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { createProviders, transcriptionAvailable } from "@scout/ai-engine";
import type { HealthResponse } from "@scout/types";
import { loadConfig, type AppConfig } from "./config";
import type { AppContext } from "./context";
import { migrate, openDb } from "./db";
import { aiRoutes } from "./routes/ai";
import { authRoutes } from "./routes/auth";
import { fileRoutes } from "./routes/files";
import { syncRoutes } from "./routes/sync";
import { AuthService } from "./services/auth";
import { RetrievalService } from "./services/retrieval";
import { SyncService } from "./services/sync";

export const VERSION = "0.1.0";

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    ctx: AppContext;
  }
}

export async function buildApp(overrides: Partial<AppConfig> = {}, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const config = loadConfig(overrides);
  const db = await openDb({ url: config.databaseUrl, dataDir: config.dataDir, memory: config.memoryDb });
  await migrate(db);
  const ctx: AppContext = {
    config,
    db,
    auth: new AuthService(db, config.jwtSecret),
    sync: new SyncService(db),
    retrieval: new RetrievalService(db),
    providers: createProviders(config.ai),
  };

  const app = Fastify({
    logger: opts.logger ?? true,
    bodyLimit: 5 * 1024 * 1024,
    trustProxy: true,
  });
  app.decorate("ctx", ctx);

  await app.register(cors, {
    origin: config.corsOrigins === "*" ? true : config.corsOrigins,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["authorization", "content-type", "accept"],
    maxAge: 600,
  });
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

  app.decorateRequest("userId", "");
  app.decorate("authenticate", async (req: FastifyRequest, reply: FastifyReply) => {
    const h = req.headers.authorization;
    const token = h?.startsWith("Bearer ") ? h.slice(7) : null;
    const userId = token ? await ctx.auth.verifyAccess(token) : null;
    if (!userId) return reply.code(401).send({ error: "Not signed in", code: "UNAUTHORIZED" });
    req.userId = userId;
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, "request failed");
    reply.code(status).send({ error: status >= 500 ? "Internal server error" : err.message, code: err.code });
  });

  app.get("/health", async (): Promise<HealthResponse> => ({
    ok: true,
    version: VERSION,
    database: db.kind,
    ai: Object.values(ctx.providers).map((p) => ({
      id: p.id,
      label: p.label,
      configured: p.configured,
      reachable: null,
      defaultModel: p.defaultModel,
      models: [],
      local: p.local,
    })),
    transcription: transcriptionAvailable(config.transcription),
    ocr: config.ocr.enabled,
  }));

  await authRoutes(app, ctx);
  await syncRoutes(app, ctx);
  await aiRoutes(app, ctx);
  await fileRoutes(app, ctx);

  // Optional: serve the statically exported web app from the same origin.
  if (config.webDistDir && existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, { root: config.webDistDir, prefix: "/", wildcard: false, extensions: ["html"] });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && req.headers.accept?.includes("text/html")) return reply.sendFile("index.html");
      return reply.code(404).send({ error: "Not found" });
    });
  }

  app.addHook("onClose", async () => db.close());
  return app;
}
