import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import type { AIConfig, TranscriptionConfig } from "@scout/ai-engine";

const env = (k: string, d = "") => (process.env[k] ?? d).trim();
const bool = (k: string, d: boolean) => {
  const v = env(k);
  return v ? !["0", "false", "no", "off"].includes(v.toLowerCase()) : d;
};

export interface AppConfig {
  port: number;
  host: string;
  publicUrl: string;
  corsOrigins: string[] | "*";
  databaseUrl: string | null;
  dataDir: string;
  uploadDir: string;
  jwtSecret: Uint8Array;
  allowRegistration: boolean;
  webDistDir: string | null;
  ai: AIConfig;
  transcription: TranscriptionConfig;
  ocr: { enabled: boolean; langs: string };
  /** In-memory database (tests). */
  memoryDb?: boolean;
}

function loadSecret(dataDir: string): Uint8Array {
  const fromEnv = env("JWT_SECRET");
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error("JWT_SECRET must be at least 32 characters.");
    return new TextEncoder().encode(fromEnv);
  }
  if (process.env.NODE_ENV === "production") throw new Error("JWT_SECRET is required in production.");
  const file = join(dataDir, "jwt-secret");
  if (!existsSync(file)) writeFileSync(file, randomBytes(48).toString("base64url"), { mode: 0o600 });
  return new TextEncoder().encode(readFileSync(file, "utf8").trim());
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const dataDir = resolve(env("DATA_DIR", "./data"));
  const uploadDir = resolve(env("UPLOAD_DIR", "./uploads"));
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(uploadDir, { recursive: true });
  const origins = env("CORS_ORIGINS", "*");
  const port = Number(env("PORT", "4000"));
  const geminiKey = env("GEMINI_API_KEY");
  return {
    port,
    host: env("HOST", "0.0.0.0"),
    publicUrl: env("PUBLIC_URL", `http://localhost:${port}`),
    corsOrigins: origins === "*" ? "*" : origins.split(",").map((s) => s.trim()).filter(Boolean),
    databaseUrl: env("DATABASE_URL") || null,
    dataDir,
    uploadDir,
    jwtSecret: overrides.jwtSecret ?? loadSecret(dataDir),
    allowRegistration: bool("ALLOW_REGISTRATION", true),
    webDistDir: env("WEB_DIST_DIR") ? resolve(env("WEB_DIST_DIR")) : null,
    ai: {
      ollama: env("OLLAMA_BASE_URL") ? { baseUrl: env("OLLAMA_BASE_URL"), model: env("OLLAMA_MODEL") || undefined } : undefined,
      gemini: geminiKey ? { apiKey: geminiKey, model: env("GEMINI_MODEL") || undefined } : undefined,
      openrouter: env("OPENROUTER_API_KEY")
        ? { apiKey: env("OPENROUTER_API_KEY"), model: env("OPENROUTER_MODEL") || undefined, referer: env("PUBLIC_URL") || undefined }
        : undefined,
      anthropic: env("ANTHROPIC_API_KEY") ? { apiKey: env("ANTHROPIC_API_KEY"), model: env("ANTHROPIC_MODEL") || undefined } : undefined,
    },
    transcription: {
      whisperUrl: env("WHISPER_URL") || undefined,
      whisperApiKey: env("WHISPER_API_KEY") || undefined,
      whisperModel: env("WHISPER_MODEL") || undefined,
      geminiApiKey: geminiKey || undefined,
      geminiModel: env("GEMINI_MODEL") || undefined,
    },
    ocr: { enabled: bool("OCR_ENABLED", true), langs: env("OCR_LANGS", "eng+por") },
    ...overrides,
  };
}
