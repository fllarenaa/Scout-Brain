import type { AIProviderId } from "@scout/types";
import { ensureOk, lines, ProviderError, sseJson } from "./stream";

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface StreamOptions {
  model?: string | null;
  signal?: AbortSignal;
  maxTokens?: number;
}

export interface ChatProvider {
  id: AIProviderId;
  label: string;
  local: boolean;
  configured: boolean;
  defaultModel: string;
  /** Known/suggested models. For Ollama this queries the server. */
  listModels(): Promise<string[]>;
  /** Cheap reachability check (no tokens spent). */
  ping(): Promise<boolean>;
  stream(messages: LlmMessage[], opts?: StreamOptions): AsyncGenerator<string>;
}

export interface AIConfig {
  ollama?: { baseUrl: string; model?: string };
  gemini?: { apiKey: string; model?: string };
  openrouter?: { apiKey: string; model?: string; referer?: string };
  anthropic?: { apiKey: string; model?: string };
  /** Injected for tests or proxies. */
  fetch?: typeof fetch;
}

const timeout = (ms: number) => AbortSignal.timeout(ms);
const any = (...signals: Array<AbortSignal | undefined>) => AbortSignal.any(signals.filter(Boolean) as AbortSignal[]);

export function ollamaProvider(cfg: AIConfig["ollama"], f: typeof fetch = fetch): ChatProvider {
  const base = (cfg?.baseUrl ?? "").replace(/\/+$/, "");
  const defaultModel = cfg?.model ?? "llama3.2";
  return {
    id: "ollama",
    label: "Ollama (local)",
    local: true,
    configured: !!base,
    defaultModel,
    async listModels() {
      if (!base) return [];
      try {
        const res = await f(`${base}/api/tags`, { signal: timeout(4000) });
        if (!res.ok) return [defaultModel];
        const j = (await res.json()) as { models?: Array<{ name: string }> };
        return j.models?.map((m) => m.name) ?? [defaultModel];
      } catch {
        return [defaultModel];
      }
    },
    async ping() {
      if (!base) return false;
      try {
        return (await f(`${base}/api/tags`, { signal: timeout(3000) })).ok;
      } catch {
        return false;
      }
    },
    async *stream(messages, opts = {}) {
      if (!base) throw new ProviderError("Ollama is not configured (set OLLAMA_BASE_URL).");
      let res: Response;
      try {
        res = await f(`${base}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: opts.model || defaultModel, messages, stream: true }),
          signal: opts.signal,
        });
      } catch (e) {
        throw new ProviderError(`Could not reach Ollama at ${base}. Is it running? (${(e as Error).message})`);
      }
      await ensureOk(res, "Ollama");
      for await (const line of lines(res)) {
        if (!line.trim()) continue;
        const j = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean };
        if (j.error) throw new ProviderError(`Ollama: ${j.error}`);
        if (j.message?.content) yield j.message.content;
        if (j.done) return;
      }
    },
  };
}

export function geminiProvider(cfg: AIConfig["gemini"], f: typeof fetch = fetch): ChatProvider {
  const key = cfg?.apiKey ?? "";
  const defaultModel = cfg?.model ?? "gemini-2.5-flash";
  const base = "https://generativelanguage.googleapis.com/v1beta";
  return {
    id: "gemini",
    label: "Google Gemini",
    local: false,
    configured: !!key,
    defaultModel,
    async listModels() {
      return [defaultModel, "gemini-2.5-flash", "gemini-2.5-pro"].filter((v, i, a) => a.indexOf(v) === i);
    },
    async ping() {
      if (!key) return false;
      try {
        return (await f(`${base}/models?pageSize=1`, { headers: { "x-goog-api-key": key }, signal: timeout(5000) })).ok;
      } catch {
        return false;
      }
    },
    async *stream(messages, opts = {}) {
      if (!key) throw new ProviderError("Gemini is not configured (set GEMINI_API_KEY).");
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
      const res = await f(`${base}/models/${encodeURIComponent(opts.model || defaultModel)}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents,
          generationConfig: { maxOutputTokens: opts.maxTokens ?? 2048 },
        }),
        signal: opts.signal,
      });
      await ensureOk(res, "Gemini");
      for await (const j of sseJson<{ candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }>(res)) {
        for (const p of j.candidates?.[0]?.content?.parts ?? []) if (p.text) yield p.text;
      }
    },
  };
}

export function openRouterProvider(cfg: AIConfig["openrouter"], f: typeof fetch = fetch): ChatProvider {
  const key = cfg?.apiKey ?? "";
  const defaultModel = cfg?.model ?? "meta-llama/llama-3.3-70b-instruct:free";
  return {
    id: "openrouter",
    label: "OpenRouter",
    local: false,
    configured: !!key,
    defaultModel,
    async listModels() {
      return [defaultModel];
    },
    async ping() {
      if (!key) return false;
      try {
        return (await f("https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${key}` }, signal: timeout(5000) })).ok;
      } catch {
        return false;
      }
    },
    async *stream(messages, opts = {}) {
      if (!key) throw new ProviderError("OpenRouter is not configured (set OPENROUTER_API_KEY).");
      const res = await f("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${key}`,
          "x-title": "Scout Brain",
          ...(cfg?.referer ? { "http-referer": cfg.referer } : {}),
        },
        body: JSON.stringify({ model: opts.model || defaultModel, messages, stream: true, max_tokens: opts.maxTokens ?? 2048 }),
        signal: opts.signal,
      });
      await ensureOk(res, "OpenRouter");
      for await (const j of sseJson<{ choices?: Array<{ delta?: { content?: string } }>; error?: { message?: string } }>(res)) {
        if (j.error) throw new ProviderError(`OpenRouter: ${j.error.message ?? "error"}`);
        const t = j.choices?.[0]?.delta?.content;
        if (t) yield t;
      }
    },
  };
}

export function anthropicProvider(cfg: AIConfig["anthropic"], f: typeof fetch = fetch): ChatProvider {
  const key = cfg?.apiKey ?? "";
  const defaultModel = cfg?.model ?? "claude-haiku-5-5";
  return {
    id: "anthropic",
    label: "Anthropic Claude",
    local: false,
    configured: !!key,
    defaultModel,
    async listModels() {
      return [defaultModel, "claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"].filter((v, i, a) => a.indexOf(v) === i);
    },
    async ping() {
      if (!key) return false;
      try {
        const res = await f("https://api.anthropic.com/v1/models?limit=1", {
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
          signal: timeout(5000),
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    async *stream(messages, opts = {}) {
      if (!key) throw new ProviderError("Anthropic is not configured (set ANTHROPIC_API_KEY).");
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const res = await f("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: opts.model || defaultModel,
          max_tokens: opts.maxTokens ?? 2048,
          system: system || undefined,
          messages: messages.filter((m) => m.role !== "system"),
          stream: true,
        }),
        signal: opts.signal,
      });
      await ensureOk(res, "Anthropic");
      for await (const j of sseJson<{ type: string; delta?: { type?: string; text?: string }; error?: { message?: string } }>(res)) {
        if (j.type === "error") throw new ProviderError(`Anthropic: ${j.error?.message ?? "error"}`);
        if (j.type === "content_block_delta" && j.delta?.type === "text_delta" && j.delta.text) yield j.delta.text;
      }
    },
  };
}

/**
 * Built-in fallback that needs no model at all: answers with the most relevant passages
 * from the user's own notes. Clearly labelled so it is never mistaken for a generated answer.
 */
export function builtinProvider(): ChatProvider {
  return {
    id: "builtin",
    label: "Built-in (no model — shows matching notes)",
    local: true,
    configured: true,
    defaultModel: "retrieval",
    async listModels() {
      return ["retrieval"];
    },
    async ping() {
      return true;
    },
    async *stream(messages) {
      const ctx = messages.find((m) => m.role === "system" && m.content.includes("<sources>"))?.content ?? "";
      const blocks = [...ctx.matchAll(/<source index="(\d+)" title="([^"]*)">\n?([\s\S]*?)<\/source>/g)];
      if (!blocks.length) {
        yield "No AI model is configured and I couldn't find anything in your notes that matches. Configure Ollama (free, local) or an API key in the server settings to get generated answers.";
        return;
      }
      yield "No AI model is configured, so here are the most relevant passages from your notes:\n\n";
      for (const [, i, title, text] of blocks.slice(0, 4)) {
        const passage = text!.replace(/^#{1,6}\s+/gm, "").replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, "$1").trim().replace(/\s+/g, " ").slice(0, 400);
        yield `**${title}** [${i}]\n> ${passage}${passage.length >= 400 ? "…" : ""}\n\n`;
      }
      yield "_Tip: run Ollama locally for free generated answers._";
    },
  };
}

export function createProviders(cfg: AIConfig): Record<AIProviderId, ChatProvider> {
  const f = cfg.fetch ?? fetch;
  return {
    ollama: ollamaProvider(cfg.ollama, f),
    gemini: geminiProvider(cfg.gemini, f),
    openrouter: openRouterProvider(cfg.openrouter, f),
    anthropic: anthropicProvider(cfg.anthropic, f),
    builtin: builtinProvider(),
  };
}

/** Explicit choice if usable, else first configured in order: Ollama (free) → Gemini → OpenRouter → Anthropic → built-in. */
export function pickProvider(
  providers: Record<AIProviderId, ChatProvider>,
  preferred?: AIProviderId | null,
): ChatProvider {
  if (preferred && providers[preferred]?.configured) return providers[preferred];
  for (const id of ["ollama", "gemini", "openrouter", "anthropic"] as const) if (providers[id].configured) return providers[id];
  return providers.builtin;
}

export { any as anySignal };
