import type { FastifyInstance } from "fastify";
import type { SyncMutation } from "@scout/types";
import { searchQuerySchema, syncPullQuerySchema, syncPushSchema } from "@scout/validation";
import type { AppContext } from "../context";
import { parseBody } from "./util";

export async function syncRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/sync/push", { preHandler: app.authenticate, bodyLimit: 25 * 1024 * 1024 }, async (req) => {
    const body = parseBody(syncPushSchema, req.body);
    const results = await ctx.sync.push(req.userId, body.deviceId, body.mutations as SyncMutation[]);
    return { results };
  });

  app.get("/sync/pull", { preHandler: app.authenticate }, async (req) => {
    const q = parseBody(syncPullQuerySchema, req.query);
    return ctx.sync.pull(req.userId, q.cursor, q.limit);
  });

  app.get("/search", { preHandler: app.authenticate }, async (req) => {
    const q = parseBody(searchQuerySchema, req.query);
    return { hits: await ctx.retrieval.search(req.userId, q.q, q.limit) };
  });
}
