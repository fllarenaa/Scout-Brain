import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { normalizeTitle } from "@scout/core";
import type { ChatMessage, Note, SourceRef } from "@scout/types";
import { Markdown } from "@/components/markdown";
import { Chip, Empty, IconButton, Text } from "@/components/ui";
import { useVoiceRecorder } from "@/lib/recorder";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: SourceRef[];
  provider?: string | null;
  streaming?: boolean;
  error?: string;
}

export default function Assistant() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ c?: string; note?: string }>();
  const { api, health, online } = useScout();
  const { items: notes } = useRecords("note");
  const [conversationId, setConversationId] = useState<string | null>(params.c ?? null);
  const [scopeNoteId, setScopeNoteId] = useState<string | null>(params.note ?? null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<FlatList<UiMessage>>(null);
  const voice = useVoiceRecorder();
  const scopeNote = (notes as Note[]).find((n) => n.id === scopeNoteId);
  const byTitle = new Map((notes as Note[]).map((n) => [normalizeTitle(n.title), n.id]));

  // Navigated here with a conversation or a document to ask about.
  useEffect(() => {
    if (params.c && params.c !== conversationId) setConversationId(params.c);
    if (params.note) {
      setScopeNoteId(params.note);
      setConversationId(null);
      setMessages([]);
    }
  }, [params.c, params.note]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!conversationId || busy) return;
    setLoading(true);
    api.ai
      .messages(conversationId)
      .then((m) => setMessages(m.filter((x) => x.role !== "system").map(toUi)))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [api, conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  function newChat() {
    abort.current?.abort();
    setConversationId(null);
    setScopeNoteId(null);
    setMessages([]);
    router.setParams({ c: undefined, note: undefined });
  }

  async function send(text = input) {
    const q = text.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    const aid = `pending-${Date.now()}`;
    setMessages((m) => [...m, { id: `u-${Date.now()}`, role: "user", content: q, sources: [] }, { id: aid, role: "assistant", content: "", sources: [], streaming: true }]);
    const patch = (fn: (m: UiMessage) => UiMessage) => setMessages((all) => all.map((m) => (m.id === aid ? fn(m) : m)));
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      await api.ai.chat(
        { conversationId, message: q, noteId: conversationId ? null : scopeNoteId },
        (e) => {
          if (e.type === "meta") {
            setConversationId(e.conversationId);
            patch((m) => ({ ...m, sources: e.sources, provider: e.provider }));
          } else if (e.type === "delta") patch((m) => ({ ...m, content: m.content + e.text }));
          else if (e.type === "error") patch((m) => ({ ...m, error: e.message }));
          else if (e.type === "done") patch((m) => ({ ...m, id: e.message.id }));
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!ctrl.signal.aborted)
        patch((m) => ({ ...m, error: (e as Error).name === "NetworkError" ? "You're offline. The assistant needs a connection to your server." : (e as Error).message }));
    } finally {
      patch((m) => ({ ...m, streaming: false }));
      setBusy(false);
    }
  }

  async function toggleVoice() {
    if (!voice.recording) return void voice.start();
    const uri = await voice.stop();
    if (!uri) return;
    try {
      const form = new FormData();
      form.append("file", { uri, name: "question.m4a", type: "audio/m4a" } as unknown as Blob);
      const { text } = await api.ai.transcribe(form);
      if (text) await send(text);
    } catch (e) {
      setMessages((m) => [...m, { id: `err-${Date.now()}`, role: "assistant", content: "", sources: [], error: `Voice input failed: ${(e as Error).message}` }]);
    }
  }

  const suggestions = scopeNote ? ["Summarize this document", "What are the key dates and amounts?"] : ["What did I note this week?", "Summarize my open projects"];

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.c.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6 }}>
        <Text v="heading" style={{ flex: 1, paddingLeft: 8 }}>Assistant</Text>
        <IconButton icon="time-outline" label="Conversation history" onPress={() => router.push("/conversations")} />
        <IconButton icon="create-outline" label="New chat" onPress={newChat} />
      </View>
      {scopeNote && !conversationId && (
        <View style={{ marginHorizontal: 20, marginBottom: 6, flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: 12, backgroundColor: t.c.accentSoft }}>
          <Ionicons name="document-text-outline" size={16} color={t.c.accent} />
          <Text v="small" color={t.c.accent} numberOfLines={1} style={{ flex: 1 }}>Asking about “{scopeNote.title}”</Text>
          <Pressable onPress={() => setScopeNoteId(null)} hitSlop={10} accessibilityLabel="Remove document scope"><Ionicons name="close" size={16} color={t.c.accent} /></Pressable>
        </View>
      )}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }} keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}>
        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={t.c.accent} />
        ) : (
          <FlatList
            ref={list}
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 20, gap: 20, flexGrow: 1 }}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
            keyboardDismissMode="interactive"
            ListEmptyComponent={
              <Empty
                icon="sparkles-outline"
                title={scopeNote ? "Ask about this document" : "Ask your second brain"}
                body={online ? "Answers come from your notes and documents, with sources you can tap." : "You're offline. Your notes are still available in Knowledge."}
                action={
                  <View style={{ gap: 8, alignItems: "center" }}>
                    {suggestions.map((s) => <Chip key={s} label={s} onPress={() => void send(s)} />)}
                  </View>
                }
              />
            }
            renderItem={({ item: m }) =>
              m.role === "user" ? (
                <View style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: t.c.accent, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <Text color={t.c.accentText}>{m.content}</Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {m.content ? (
                    <Markdown
                      onWikiLink={(title) => {
                        const id = byTitle.get(normalizeTitle(title));
                        if (id) router.push(`/note/${id}`);
                      }}
                      onCitation={(n) => m.sources[n - 1] && router.push(`/note/${m.sources[n - 1]!.noteId}`)}
                    >
                      {m.content}
                    </Markdown>
                  ) : m.streaming && !m.error ? (
                    <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                      <ActivityIndicator size="small" color={t.c.textMuted} />
                      <Text v="small" muted>Searching your notes…</Text>
                    </View>
                  ) : null}
                  {m.error ? <Text v="small" color={t.c.danger}>{m.error}</Text> : null}
                  {m.sources.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {m.sources.map((s) => (
                        <Pressable
                          key={s.index}
                          onPress={() => router.push(`/note/${s.noteId}`)}
                          style={{ flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 220, paddingHorizontal: 12, height: 34, borderRadius: 999, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}
                        >
                          <Text v="caption" color={t.c.accent} style={{ fontWeight: "700" }}>{s.index}</Text>
                          <Text v="caption" numberOfLines={1}>{s.title}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}
                </View>
              )
            }
          />
        )}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 0.5, borderColor: t.c.border, backgroundColor: t.c.surface }}>
          <TextInput
            value={input}
            onChangeText={setInput}
            multiline
            placeholder={voice.recording ? `Listening… ${voice.seconds}s` : "Ask anything"}
            placeholderTextColor={t.c.textSubtle}
            style={{ flex: 1, maxHeight: 120, minHeight: 44, fontSize: 16, color: t.c.text, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, borderRadius: 22, backgroundColor: t.c.background }}
          />
          {health?.transcription && !busy && (
            <IconButton icon={voice.recording ? "stop-circle" : "mic-outline"} color={voice.recording ? t.c.danger : t.c.textMuted} label={voice.recording ? "Stop and send" : "Voice input"} onPress={() => void toggleVoice()} />
          )}
          {busy ? (
            <IconButton icon="stop-circle" label="Stop" color={t.c.textMuted} onPress={() => abort.current?.abort()} />
          ) : (
            <IconButton icon="arrow-up-circle" size={34} color={input.trim() ? t.c.accent : t.c.borderStrong} label="Send" onPress={() => void send()} />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function toUi(m: ChatMessage): UiMessage {
  return { id: m.id, role: m.role === "user" ? "user" : "assistant", content: m.content, sources: m.sources, provider: m.provider };
}
