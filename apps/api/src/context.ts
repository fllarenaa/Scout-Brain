import type { ChatProvider } from "@scout/ai-engine";
import type { AIProviderId } from "@scout/types";
import type { AppConfig } from "./config";
import type { Db } from "./db";
import type { AuthService } from "./services/auth";
import type { RetrievalService } from "./services/retrieval";
import type { SyncService } from "./services/sync";

export interface AppContext {
  config: AppConfig;
  db: Db;
  auth: AuthService;
  sync: SyncService;
  retrieval: RetrievalService;
  providers: Record<AIProviderId, ChatProvider>;
}

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
  }
}
