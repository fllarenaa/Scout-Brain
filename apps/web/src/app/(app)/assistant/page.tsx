"use client";
import { ArrowUp, FileText, MessageSquare, Mic, Plus, Sparkles, Square, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { normalizeTitle, timeAgo } from "@scout/core";
import type { AIProviderId, AIProviderInfo, ChatMessage, Conversation, Note, SourceRef } from "@scout/types";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Empty, Spinner } from "@/components/ui/misc";
import { startRecording } from "@/lib/actions";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: SourceRef[];
  provider?: string | null;
  streaming?: boolean;
  error?: string;
}

export default function AssistantPage() {
  return (
    <Suspense>
      <Assistant />
    </Suspense>
  );
}

function Assistant() {
  const params = useSearchParams();
  const router = useRouter();
  const { api, health, user, setUser } = useScout();
  const { items: notes } = useRecords("note");
  const conversationId = params.get("c");
  const scopeNoteId = params.get("note");
  const scopeNote = (notes as Note[]).find((n) => n.id === scopeNoteId) ?? null;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [recording, setRecording] = useState<null | { stop: () => Promise<Blob>; cancel: () => void }>(null);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const skipReload = useRef<string | null>(null);

  const refreshConversations = useCallback(() => api.ai.conversations().then(setConversations).catch(() => undefined), [api]);
  useEffect(() => void refreshConversations(), [refreshConversations]);
  useEffect(() => void api.ai.providers().then(setProviders).catch(() => undefined), [api]);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    if (skipReload.current === conversationId) return; // we just created it while streaming
    setLoadingHistory(true);
    api.ai
      .messages(conversationId)
      .then((m) => setMessages(m.filter((x) => x.role !== "system").map(toUi)))
      .catch((e) => toast.error("Couldn't load conversation", { description: (e as Error).message }))
      .finally(() => setLoadingHistory(false));
  }, [api, conversationId]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function send(text = input) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    const assistantId = `pending-${Date.now()}`;
    setMessages((m) => [...m, { id: `u-${Date.now()}`, role: "user", content: q, sources: [] }, { id: assistantId, role: "assistant", content: "", sources: [], streaming: true }]);
    const ctrl = new AbortController();
    abort.current = ctrl;
    const patch = (fn: (m: UiMessage) => UiMessage) => setMessages((all) => all.map((m) => (m.id === assistantId ? fn(m) : m)));
    try {
      await api.ai.chat(
        { conversationId, message: q, noteId: conversationId ? null : scopeNoteId },
        (e) => {
          if (e.type === "meta") {
            patch((m) => ({ ...m, sources: e.sources, provider: e.provider }));
            if (!conversationId) {
              skipReload.current = e.conversationId;
              router.replace(`/assistant/?c=${e.conversationId}`);
            }
          } else if (e.type === "delta") patch((m) => ({ ...m, content: m.content + e.text }));
          else if (e.type === "error") patch((m) => ({ ...m, error: e.message }));
          else if (e.type === "done") patch((m) => ({ ...m, id: e.message.id, streaming: false }));
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted) patch((m) => ({ ...m, error: (e as Error).message }));
    } finally {
      patch((m) => ({ ...m, streaming: false }));
      setBusy(false);
      abort.current = null;
      void refreshConversations();
    }
  }

  async function voice() {
    if (recording) {
      const blob = await recording.stop();
      setRecording(null);
      try {
        const form = new FormData();
        form.append("file", blob, "question.webm");
        const { text } = await api.ai.transcribe(form);
        setInput((p) => (p ? `${p} ${text}` : text));
      } catch (e) {
        toast.error("Transcription failed", { description: (e as Error).message });
      }
      return;
    }
    try {
      setRecording(await startRecording());
    } catch {
      toast.error("Microphone unavailable");
    }
  }

  const byTitle = new Map((notes as Note[]).map((n) => [normalizeTitle(n.title), n.id]));
  const configured = providers.filter((p) => p.configured);
  const activeProvider = user?.settings.aiProvider ?? "";

  return (
    <div className="flex h-full">
      <aside className="hidden w-[260px] shrink-0 flex-col border-r border-border lg:flex">
        <div className="p-3">
          <Button className="w-full" onClick={() => router.push("/assistant/")}><Plus /> New chat</Button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-2 pb-4">
          {conversations.map((c) => (
            <div key={c.id} className={cn("group flex items-center rounded-md", c.id === conversationId && "bg-surface")}>
              <Link href={`/assistant/?c=${c.id}`} className="min-w-0 flex-1 px-3 py-2">
                <span className="block truncate text-[13px]">{c.title}</span>
                <span className="text-[11px] text-subtle">{timeAgo(c.updatedAt)}</span>
              </Link>
              <button
                aria-label="Delete conversation"
                className="mr-1 hidden p-1.5 text-subtle hover:text-danger group-hover:block"
                onClick={async () => {
                  await api.ai.deleteConversation(c.id);
                  if (c.id === conversationId) router.push("/assistant/");
                  void refreshConversations();
                }}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          {!conversations.length && <p className="px-3 text-[12px] text-subtle">Your conversations appear here and on your phone.</p>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-[13px]">
            {scopeNote && !conversationId ? (
              <span className="flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-accent">
                <FileText className="size-3.5" /> Asking about “{scopeNote.title}”
                <button onClick={() => router.push("/assistant/")} aria-label="Remove scope"><X className="size-3.5" /></button>
              </span>
            ) : (
              <span className="text-muted">Answers come from your notes, with sources.</span>
            )}
          </div>
          <Select
            value={activeProvider}
            onChange={async (e) => setUser(await api.auth.updateSettings({ aiProvider: (e.target.value || null) as AIProviderId | null, aiModel: null }))}
            className="h-8 w-auto text-[12.5px]"
            aria-label="AI provider"
          >
            <option value="">Automatic</option>
            {configured.map((p) => (
              <option key={p.id} value={p.id} disabled={p.reachable === false}>
                {p.label}{p.reachable === false ? " (unreachable)" : ""}
              </option>
            ))}
          </Select>
        </div>

        <div ref={scroller} className="scroll-thin flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[760px] px-6 py-8">
            {loadingHistory ? (
              <div className="flex justify-center py-20"><Spinner /></div>
            ) : !messages.length ? (
              <Empty
                icon={<Sparkles />}
                title={scopeNote ? `Ask about “${scopeNote.title}”` : "Ask your second brain"}
                body={
                  configured.some((p) => p.id !== "builtin")
                    ? "Scout searches your notes and documents and cites what it used."
                    : "No AI model is configured on the server yet, so answers show the most relevant passages from your notes. Add Ollama (free) or an API key to get generated answers."
                }
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {(scopeNote ? ["Summarize this document", "What are the key dates and numbers?"] : ["What did I write about this week?", "Summarize my open projects"]).map((s) => (
                      <Button key={s} size="sm" onClick={() => void send(s)}>{s}</Button>
                    ))}
                  </div>
                }
              />
            ) : (
              messages.map((m) => (
                <div key={m.id} className={cn("mb-7", m.role === "user" && "flex justify-end")}>
                  {m.role === "user" ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-accent-soft px-4 py-2.5 text-[14.5px] leading-relaxed">{m.content}</div>
                  ) : (
                    <div>
                      {m.content ? (
                        <Markdown resolveLink={(t) => byTitle.get(normalizeTitle(t)) ?? null} citationHref={(n) => (m.sources[n - 1] ? `/notes/?id=${m.sources[n - 1]!.noteId}` : null)}>
                          {m.content}
                        </Markdown>
                      ) : m.streaming && !m.error ? (
                        <span className="flex items-center gap-2 text-[13px] text-muted"><Spinner /> Searching your notes…</span>
                      ) : null}
                      {m.error && <p className="mt-2 rounded-md bg-danger/10 px-3 py-2 text-[13px] text-danger">{m.error}</p>}
                      {m.sources.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {m.sources.map((s) => (
                            <Link
                              key={s.index}
                              href={`/notes/?id=${s.noteId}`}
                              title={s.snippet}
                              className="flex max-w-[240px] items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] text-muted hover:border-border-strong hover:text-fg"
                            >
                              <span className="font-medium text-accent">{s.index}</span>
                              <span className="truncate">{s.title}</span>
                            </Link>
                          ))}
                        </div>
                      )}
                      {m.provider && !m.streaming && <p className="mt-2 text-[11px] text-subtle">via {m.provider}</p>}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="border-t border-border bg-surface px-4 py-3">
          <form
            className="mx-auto flex max-w-[760px] items-end gap-2 rounded-lg border border-border-strong bg-surface px-3 py-2 focus-within:border-accent"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={recording ? "Listening… click ■ when done" : "Ask anything about your notes"}
              className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-[14.5px] placeholder:text-subtle focus:outline-none"
            />
            {health?.transcription && (
              <Button size="icon" variant="ghost" onClick={() => void voice()} title="Voice input" className={recording ? "text-danger" : ""}>
                {recording ? <Square /> : <Mic />}
              </Button>
            )}
            {busy ? (
              <Button size="icon" variant="secondary" onClick={() => abort.current?.abort()} title="Stop"><Square /></Button>
            ) : (
              <Button size="icon" variant="primary" type="submit" disabled={!input.trim()} title="Send"><ArrowUp /></Button>
            )}
          </form>
          {!conversationId && !messages.length && (
            <p className="mx-auto mt-2 flex max-w-[760px] items-center gap-1 text-[11px] text-subtle"><MessageSquare className="size-3" /> Conversations sync to all your devices.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function toUi(m: ChatMessage): UiMessage {
  return { id: m.id, role: m.role === "user" ? "user" : "assistant", content: m.content, sources: m.sources, provider: m.provider };
}
