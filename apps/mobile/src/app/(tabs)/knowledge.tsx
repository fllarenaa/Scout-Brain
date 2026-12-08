import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { excerpt, noteData, searchLocal, timeAgo } from "@scout/core";
import type { Collection, Note, Project, Task } from "@scout/types";
import { Badge, Chip, Empty, IconButton, Skeleton, Text } from "@/components/ui";
import { pickDocuments, scanDocument, uploadAsset } from "@/lib/files";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

type Filter = "all" | "pinned" | "idea" | "document" | "voice" | `c:${string}`;

export default function Knowledge() {
  const t = useTheme();
  const router = useRouter();
  const { engine, api } = useScout();
  const { items, loading } = useRecords("note");
  const { items: collections } = useRecords("collection");
  const { items: tasks } = useRecords("task");
  const { items: projects } = useRecords("project");
  const notes = items as Note[];
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const searching = q.trim().length > 0;
  const hits = useMemo(
    () => (searching ? searchLocal(q, { notes, tasks: tasks as Task[], projects: projects as Project[] }, 50) : []),
    [q, searching, notes, tasks, projects],
  );
  const visible = useMemo(() => {
    let list = notes;
    if (filter === "pinned") list = list.filter((n) => n.pinned);
    else if (filter.startsWith("c:")) list = list.filter((n) => n.collectionId === filter.slice(2));
    else if (filter !== "all") list = list.filter((n) => n.kind === filter);
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  }, [notes, filter]);

  async function newNote() {
    const n = await engine?.create("note", noteData({ collectionId: filter.startsWith("c:") ? filter.slice(2) : null, kind: filter === "idea" ? "idea" : "note" }));
    if (n) router.push(`/note/${n.id}`);
  }

  async function importFiles(kind: "file" | "scan") {
    const assets = kind === "scan" ? [await scanDocument()].filter(Boolean) : await pickDocuments();
    if (!assets.length) return;
    setUploading(true);
    try {
      for (const a of assets) await uploadAsset(api, engine, a!, filter.startsWith("c:") ? { collectionId: filter.slice(2) } : {});
    } catch (e) {
      Alert.alert("Import failed", (e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function addMenu() {
    const options = ["New note", "Scan document", "Import PDF or file", "New collection", "Cancel"];
    const run = (i: number) => {
      if (i === 0) void newNote();
      else if (i === 1) void importFiles("scan");
      else if (i === 2) void importFiles("file");
      else if (i === 3) router.push("/collection-new");
    };
    if (Platform.OS === "ios") ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: 4 }, run);
    else Alert.alert("Add", undefined, [...options.slice(0, 4).map((o, i) => ({ text: o, onPress: () => run(i) })), { text: "Cancel", style: "cancel" as const }]);
  }

  function noteMenu(n: Note) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(n.title || "Untitled", undefined, [
      { text: n.pinned ? "Unpin" : "Pin", onPress: () => void engine?.update("note", n.id, { pinned: !n.pinned }) },
      { text: "Ask assistant", onPress: () => router.navigate({ pathname: "/assistant", params: { note: n.id } }) },
      { text: "Delete", style: "destructive", onPress: () => void engine?.remove("note", n.id) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  const filters: Array<{ id: Filter; label: string }> = [
    { id: "all", label: "All" },
    { id: "pinned", label: "Pinned" },
    { id: "idea", label: "Ideas" },
    { id: "document", label: "Documents" },
    { id: "voice", label: "Voice" },
    ...(collections as Collection[]).map((c) => ({ id: `c:${c.id}` as Filter, label: c.name })),
  ];

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.c.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8, paddingTop: 6 }}>
        <Text v="title" style={{ flex: 1 }}>Knowledge</Text>
        <IconButton icon="add-circle" size={30} color={t.c.accent} label="Add" onPress={addMenu} />
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}>
          <Ionicons name="search" size={18} color={t.c.textSubtle} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search everything" placeholderTextColor={t.c.textSubtle} returnKeyType="search" clearButtonMode="while-editing" style={{ flex: 1, fontSize: 16, color: t.c.text }} />
        </View>
      </View>
      {!searching && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 12 }}>
          {filters.map((f) => <Chip key={f.id} label={f.label} active={filter === f.id} onPress={() => setFilter(f.id)} />)}
        </ScrollView>
      )}
      {uploading && <Text v="caption" muted style={{ textAlign: "center", paddingBottom: 6 }}>Uploading and extracting text…</Text>}

      {searching ? (
        <FlatList
          data={hits}
          keyExtractor={(h) => `${h.entity}-${h.id}`}
          contentContainerStyle={{ padding: 20, gap: 10 }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Empty icon="search-outline" title="No matches" body="Search covers notes, documents, tasks and projects stored on this device." />}
          renderItem={({ item: h }) => (
            <Pressable
              onPress={() => router.push(h.entity === "note" ? `/note/${h.id}` : h.entity === "task" ? `/task/${h.id}` : `/project/${h.id}`)}
              style={{ padding: 14, borderRadius: 14, backgroundColor: t.c.surface, gap: 4 }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Badge label={h.entity} />
                <Text numberOfLines={1} style={{ flex: 1, fontWeight: "600" }}>{h.title}</Text>
              </View>
              {h.snippet ? <Text v="small" muted numberOfLines={2}>{h.snippet}</Text> : null}
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 100, gap: 10, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.c.accent} onRefresh={async () => { setRefreshing(true); await engine?.sync(); setRefreshing(false); }} />}
          ListEmptyComponent={
            loading ? (
              <View style={{ gap: 10 }}><Skeleton height={70} /><Skeleton height={70} /></View>
            ) : (
              <Empty icon="library-outline" title="Nothing here yet" body="Write a note, scan a document or import a PDF. Everything syncs to your other devices." action={<Chip label="New note" icon="add" active onPress={() => void newNote()} />} />
            )
          }
          renderItem={({ item: n }) => (
            <Pressable
              onPress={() => router.push(`/note/${n.id}`)}
              onLongPress={() => noteMenu(n)}
              style={({ pressed }) => ({ padding: 16, borderRadius: 14, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong, opacity: pressed ? 0.85 : 1, gap: 4 })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {n.pinned && <Ionicons name="pin" size={13} color={t.c.accent} />}
                {n.kind === "idea" && <Ionicons name="bulb" size={13} color={t.c.warning} />}
                {n.kind === "document" && <Ionicons name="document-text" size={13} color={t.c.textMuted} />}
                {n.kind === "voice" && <Ionicons name="mic" size={13} color={t.c.textMuted} />}
                <Text numberOfLines={1} style={{ flex: 1, fontWeight: "600" }}>{n.title || "Untitled"}</Text>
                <Text v="caption" subtle>{timeAgo(n.updatedAt)}</Text>
              </View>
              <Text v="small" muted numberOfLines={2}>{excerpt(n.body, 140) || "Empty note"}</Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}
