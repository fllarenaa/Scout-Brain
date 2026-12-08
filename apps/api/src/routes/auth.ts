import type { FastifyInstance } from "fastify";
import { loginSchema, refreshSchema, registerSchema, settingsPatchSchema } from "@scout/validation";
import type { AppContext } from "../context";
import { parseBody } from "./util";

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/auth/register", limited, async (req, reply) => {
    if (!ctx.config.allowRegistration) return reply.code(403).send({ error: "Registration is disabled on this server.", code: "REGISTRATION_DISABLED" });
    const body = parseBody(registerSchema, req.body);
    const user = await ctx.auth.register(body.email, body.password, body.name);
    const tokens = await ctx.auth.issueTokens(user.id, req.headers["user-agent"]);
    return reply.code(201).send({ user, tokens });
  });

  app.post("/auth/login", limited, async (req, reply) => {
    const body = parseBody(loginSchema, req.body);
    const user = await ctx.auth.verify(body.email, body.password);
    if (!user) return reply.code(401).send({ error: "Incorrect email or password.", code: "BAD_CREDENTIALS" });
    const tokens = await ctx.auth.issueTokens(user.id, req.headers["user-agent"]);
    return { user, tokens };
  });

  app.post("/auth/refresh", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { refreshToken } = parseBody(refreshSchema, req.body);
    const out = await ctx.auth.refresh(refreshToken, req.headers["user-agent"]);
    if (!out) return reply.code(401).send({ error: "Session expired. Please sign in again.", code: "REFRESH_INVALID" });
    return out;
  });

  app.post("/auth/logout", async (req) => {
    const { refreshToken } = parseBody(refreshSchema, req.body);
    await ctx.auth.revoke(refreshToken);
    return { ok: true };
  });

  app.get("/auth/me", { preHandler: app.authenticate }, async (req, reply) => {
    const user = await ctx.auth.getUser(req.userId);
    if (!user) return reply.code(401).send({ error: "Account not found" });
    return { user };
  });

  app.patch("/auth/me", { preHandler: app.authenticate }, async (req) => {
    const patch = parseBody(settingsPatchSchema, req.body);
    return { user: await ctx.auth.updateSettings(req.userId, patch) };
  });
}
