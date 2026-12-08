import { describe, expect, it } from "vitest";
import { createProviders, resolveProvider } from "./index";

const streamRes = (chunks: string[]) =>
  new Response(new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch)); c.close(); } }), { status: 200 });

async function collect(gen: AsyncGenerator<string>) {
  let s = "";
  for await (const d of gen) s += d;
  return s;
}

describe("provider streaming", () => {
  it("parses Ollama NDJSON split across chunks", async () => {
    const fetch = (async () => streamRes(['{"message":{"content":"Hel"}}\n{"mess', 'age":{"content":"lo"}}\n{"done":true}\n'])) as typeof globalThis.fetch;
    const p = createProviders({ ollama: { baseUrl: "http://x" }, fetch }).ollama;
    expect(await collect(p.stream([{ role: "user", content: "hi" }]))).toBe("Hello");
  });

  it("parses OpenRouter SSE", async () => {
    const fetch = (async () => streamRes(['data: {"choices":[{"delta":{"content":"A"}}]}\n\n', 'data: {"choices":[{"delta":{"content":"B"}}]}\n\ndata: [DONE]\n\n'])) as typeof globalThis.fetch;
    const p = createProviders({ openrouter: { apiKey: "k" }, fetch }).openrouter;
    expect(await collect(p.stream([{ role: "user", content: "hi" }]))).toBe("AB");
  });

  it("parses Anthropic SSE and sends the system prompt separately", async () => {
    let body: Record<string, unknown> = {};
    const fetch = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return streamRes([
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n\n',
        'data: {"type":"message_stop"}\n\n',
      ]);
    }) as unknown as typeof globalThis.fetch;
    const p = createProviders({ anthropic: { apiKey: "k" }, fetch }).anthropic;
    expect(await collect(p.stream([{ role: "system", content: "S" }, { role: "user", content: "q" }]))).toBe("Hi");
    expect(body.system).toBe("S");
    expect((body.messages as unknown[]).length).toBe(1);
  });

  it("parses Gemini SSE", async () => {
    const fetch = (async () => streamRes(['data: {"candidates":[{"content":{"parts":[{"text":"Olá"}]}}]}\n\n'])) as typeof globalThis.fetch;
    const p = createProviders({ gemini: { apiKey: "k" }, fetch }).gemini;
    expect(await collect(p.stream([{ role: "user", content: "oi" }]))).toBe("Olá");
  });

  it("falls back past an unreachable Ollama to the built-in provider", async () => {
    const fetch = (async () => {
      throw new TypeError("ECONNREFUSED");
    }) as typeof globalThis.fetch;
    const p = await resolveProvider(createProviders({ ollama: { baseUrl: "http://x" }, fetch }));
    expect(p.id).toBe("builtin");
  });
});
