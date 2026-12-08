import type { AIProviderId, SourceRef } from "@scout/types";
import type { ChatProvider, LlmMessage } from "./providers";

export interface RetrievedPassage {
  noteId: string;
  title: string;
  text: string;
  score: number;
}

export const SYSTEM_PROMPT = `You are Scout, the assistant inside Scout Brain, a personal knowledge base.
Answer using the user's notes provided in <sources> when they are relevant, and cite them inline as [1], [2] matching the source index.
If the sources don't contain the answer, say so briefly and answer from general knowledge, making clear which parts are not from their notes.
Be concise and concrete. Use Markdown for lists and code. Reply in the same language the user writes in.`;

/** Splits long text into overlapping chunks so retrieval can point at the relevant passage. */
export function chunkText(text: string, size = 900, overlap = 150): string[] {
  const clean = text.replace(/\r/g, "");
  if (clean.length <= size) return [clean];
  const chunks: string[] = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(clean.length, i + size);
    if (end < clean.length) {
      const para = clean.lastIndexOf("\n\n", end);
      const sentence = clean.lastIndexOf(". ", end);
      const cut = para > i + size / 2 ? para : sentence > i + size / 2 ? sentence + 1 : end;
      end = cut;
    }
    chunks.push(clean.slice(i, end).trim());
    if (end >= clean.length) break;
    i = Math.max(end - overlap, i + 1);
  }
  return chunks.filter(Boolean);
}

export function toSourceRefs(passages: RetrievedPassage[]): SourceRef[] {
  return passages.map((p, i) => ({
    index: i + 1,
    noteId: p.noteId,
    title: p.title || "Untitled",
    snippet: p.text.replace(/\s+/g, " ").slice(0, 220),
  }));
}

const esc = (s: string) => s.replace(/"/g, "'");

export function buildMessages(opts: {
  history: Array<{ role: "user" | "assistant"; content: string }>;
  question: string;
  passages: RetrievedPassage[];
  documentTitle?: string | null;
}): LlmMessage[] {
  const sources = opts.passages
    .map((p, i) => `<source index="${i + 1}" title="${esc(p.title || "Untitled")}">\n${p.text.trim()}\n</source>`)
    .join("\n");
  const scope = opts.documentTitle ? `\nThe user is asking about the document "${opts.documentTitle}". Prefer its content.` : "";
  const system = `${SYSTEM_PROMPT}${scope}\n\n<sources>\n${sources || "(no matching notes)"}\n</sources>`;
  const history = opts.history.slice(-12);
  return [{ role: "system", content: system }, ...history, { role: "user", content: opts.question }];
}

/** Picks a usable provider: explicit choice → first configured and reachable → built-in fallback. */
export async function resolveProvider(
  providers: Record<AIProviderId, ChatProvider>,
  preferred?: AIProviderId | null,
): Promise<ChatProvider> {
  if (preferred && providers[preferred]?.configured) return providers[preferred];
  for (const id of ["ollama", "gemini", "openrouter", "anthropic"] as const) {
    const p = providers[id];
    if (p.configured && (await p.ping())) return p;
  }
  return providers.builtin;
}

export function titleFromQuestion(q: string): string {
  const t = q.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}
