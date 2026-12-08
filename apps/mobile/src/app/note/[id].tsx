import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { allTags, backlinks, extractTags, noteData, normalizeTitle, outgoingLinks, relatedNotes, timeAgo } from "@scout/core";
import type { Collection, Note } from "@scout/types";
import { Markdown } from "@/components/markdown";
import { Badge, Chip, Empty, IconButton, SectionHeader, Text } from "@/components/ui";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const { engine, api } = useScout();
  const { items, loading } = useRecords("note");
  const { items: collections } = useRecords("collection");
  const notes = items as Note[];
  const note = notes.find((n) => n.id === id);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (!note) return;
    if (!initialized.current) {
      initialized.current = true;
      setEditing(!note.body);
    }
    if (!dirty.current) {
      setTitle(note.title);
      setBody(note.body);
    }
  }, [note]);

  const flush = (nextTitle: string, nextBody: string) => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (note) await engine?.update("note", note.id, { title: nextTitle, body: nextBody, tags: [...new Set([...note.tags.filter((x) => nextBody.includes(`#${x}`)), ...extractTags(nextBody)])] });
      dirty.current = false;
    }, 500);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const byTitle = useMemo(() => new Map(notes.map((n) => [normalizeTitle(n.title), n.id])), [notes]);
  const back = useMemo(() => (note ? backlinks(notes, note) : []), [notes, note]);
  const out = useMemo(() => (note ? outgoingLinks(notes, note) : { resolved: [], unresolved: [] }), [notes, note]);
  const related = useMemo(() => (note ? relatedNotes(notes, note, 4) : []), [notes, note]);

  if (!note) {
    return loading ? null : <Empty icon="document-outline" title="Note not found" body="It may have been deleted on another device." />;
  }

  async function openWikiLink(linkTitle: string) {
    const target = byTitle.get(normalizeTitle(linkTitle));
    if (target) return router.push(`/note/${target}`);
    const created = await engine?.create("note", noteData({ title: linkTitle, collectionId: note!.collectionId }));
    if (created) router.push(`/note/${created.id}`);
  }

  function menu() {
    Alert.alert(note!.title || "Untitled", undefined, [
      { text: note!.pinned ? "Unpin" : "Pin", onPress: () => void engine?.update("note", note!.id, { pinned: !note!.pinned }) },
      ...((collections as Collection[]).length ? [{ text: "Move to collection…", onPress: () => pickCollection() }] : []),
      {
        text: "Delete",
        style: "destructive" as const,
        onPress: () =>
          Alert.alert("Delete note?", "It will be removed from all your devices.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => { await engine?.remove("note", note!.id); router.back(); } },
          ]),
      },
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function pickCollection() {
    Alert.alert("Move to collection", undefined, [
      { text: "No collection", onPress: () => void engine?.update("note", note!.id, { collectionId: null }) },
      ...(collections as Collection[]).slice(0, 8).map((c) => ({ text: c.name, onPress: () => void engine?.update("note", note!.id, { collectionId: c.id }) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: t.c.background }} keyboardVerticalOffset={100}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={{ flexDirection: "row" }}>
              <IconButton icon="sparkles-outline" label="Ask the assistant about this note" color={t.c.accent} onPress={() => router.navigate({ pathname: "/assistant", params: { note: note.id } })} />
              <IconButton icon={editing ? "eye-outline" : "create-outline"} label={editing ? "Preview" : "Edit"} color={t.c.accent} onPress={() => setEditing((e) => !e)} />
              <IconButton icon="ellipsis-horizontal-circle-outline" label="More" color={t.c.accent} onPress={menu} />
            </View>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80 }} keyboardDismissMode="interactive">
        <TextInput
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            flush(v, body);
          }}
          placeholder="Untitled"
          placeholderTextColor={t.c.textSubtle}
          multiline
          style={{ fontSize: 26, fontWeight: "700", letterSpacing: -0.5, color: t.c.text }}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 6 }}>
          <Text v="caption" subtle>Edited {timeAgo(note.updatedAt)}</Text>
          {note.pinned && <Badge label="pinned" tone="accent" />}
          {note.kind !== "note" && <Badge label={note.kind} />}
          {allTags(note).map((tag) => <Badge key={tag} label={`#${tag}`} tone="accent" />)}
        </View>
        {note.fileId && (
          <Pressable
            onPress={async () => {
              try {
                await WebBrowser.openBrowserAsync(await api.files.signedUrl(note.fileId!));
              } catch (e) {
                Alert.alert("Can't open file", (e as Error).message);
              }
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}
          >
            <Ionicons name={note.kind === "voice" ? "play-circle-outline" : "document-attach-outline"} size={20} color={t.c.accent} />
            <Text v="small" style={{ flex: 1 }}>{note.kind === "voice" ? "Play original recording" : "Open original document"}</Text>
            <Ionicons name="open-outline" size={16} color={t.c.textSubtle} />
          </Pressable>
        )}
        <View style={{ marginTop: 18 }}>
          {editing ? (
            <TextInput
              value={body}
              onChangeText={(v) => {
                setBody(v);
                flush(title, v);
              }}
              autoFocus={!note.body}
              multiline
              placeholder={"Write in Markdown.\nLink notes with [[Title]] · tag with #tag"}
              placeholderTextColor={t.c.textSubtle}
              style={{ fontSize: 16, lineHeight: 24, color: t.c.text, minHeight: 300, textAlignVertical: "top" }}
            />
          ) : body.trim() ? (
            <Pressable onLongPress={() => setEditing(true)}>
              <Markdown onWikiLink={(x) => void openWikiLink(x)}>{body}</Markdown>
            </Pressable>
          ) : (
            <Pressable onPress={() => setEditing(true)}><Text muted>Empty note. Tap to write.</Text></Pressable>
          )}
        </View>

        {(back.length > 0 || out.resolved.length > 0 || out.unresolved.length > 0) && (
          <>
            <SectionHeader title="Links" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {out.resolved.map((n) => <Chip key={n.id} icon="arrow-forward" label={n.title || "Untitled"} onPress={() => router.push(`/note/${n.id}`)} />)}
              {out.unresolved.map((x) => <Chip key={x} icon="add" label={x} onPress={() => void openWikiLink(x)} />)}
            </View>
          </>
        )}
        <SectionHeader title={`Backlinks (${back.length})`} />
        {back.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {back.map((n) => <Chip key={n.id} icon="arrow-back" label={n.title || "Untitled"} onPress={() => router.push(`/note/${n.id}`)} />)}
          </View>
        ) : (
          <Text v="caption" subtle>No notes link here yet. Mention it as [[{note.title || "Title"}]] in another note.</Text>
        )}
        {related.length > 0 && (
          <>
            <SectionHeader title="Related" />
            <View style={{ gap: 8 }}>
              {related.map((r) => (
                <Pressable key={r.note.id} onPress={() => router.push(`/note/${r.note.id}`)} style={{ padding: 12, borderRadius: 12, backgroundColor: t.c.surface }}>
                  <Text v="small" style={{ fontWeight: "600" }}>{r.note.title || "Untitled"}</Text>
                  <Text v="caption" subtle>{r.reason}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
