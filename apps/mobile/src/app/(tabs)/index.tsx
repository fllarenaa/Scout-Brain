import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { excerpt, formatDue, greeting, groupTasks, statusPatch, timeAgo, upcomingDeadlines } from "@scout/core";
import type { Note, Project, Task } from "@scout/types";
import { Card, Empty, Row, SectionHeader, Skeleton, SyncPill, Text, type IconName } from "@/components/ui";
import { pickDocuments, scanDocument, uploadAsset } from "@/lib/files";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function Home() {
  const t = useTheme();
  const router = useRouter();
  const { user, engine, api } = useScout();
  const { items: notes, loading } = useRecords("note");
  const { items: tasks } = useRecords("task");
  const { items: projects } = useRecords("project");
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);

  const groups = useMemo(() => groupTasks(tasks as Task[]), [tasks]);
  const focus = [...groups.overdue, ...groups.today].slice(0, 6);
  const deadlines = useMemo(() => upcomingDeadlines(tasks as Task[], projects as Project[], new Date(), 7).slice(0, 4), [tasks, projects]);
  const recent = useMemo(() => [...(notes as Note[])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5), [notes]);

  async function importAssets(kind: "scan" | "file") {
    const assets = kind === "scan" ? [await scanDocument()].filter(Boolean) : await pickDocuments();
    if (!assets.length) return;
    setImporting(true);
    try {
      for (const a of assets) {
        const r = await uploadAsset(api, engine, a!);
        if (r.note && assets.length === 1) router.push(`/note/${r.note.id}`);
        if (r.warnings?.length) Alert.alert("Imported", r.warnings.join("\n"));
      }
    } catch (e) {
      Alert.alert("Import failed", (e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  const actions: Array<{ icon: IconName; label: string; onPress: () => void }> = [
    { icon: "create-outline", label: "Note", onPress: () => router.push({ pathname: "/capture", params: { mode: "note" } }) },
    { icon: "checkbox-outline", label: "Task", onPress: () => router.push({ pathname: "/capture", params: { mode: "task" } }) },
    { icon: "mic-outline", label: "Voice", onPress: () => router.push({ pathname: "/capture", params: { mode: "voice" } }) },
    { icon: "scan-outline", label: "Scan", onPress: () => void importAssets("scan") },
    { icon: "document-attach-outline", label: "Import", onPress: () => void importAssets("file") },
  ];

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.c.background }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.c.accent} onRefresh={async () => { setRefreshing(true); await engine?.sync(); setRefreshing(false); }} />}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text v="caption" muted>{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</Text>
          <SyncPill />
        </View>
        <Text v="title" style={{ marginTop: 6 }}>{greeting()}, {user?.name.split(" ")[0]}</Text>

        <View style={{ flexDirection: "row", gap: 8, marginTop: 22 }}>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                a.onPress();
              }}
              accessibilityLabel={a.label}
              disabled={importing}
              style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 6, paddingVertical: 14, borderRadius: 14, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong, opacity: pressed || importing ? 0.6 : 1 })}
            >
              <Ionicons name={a.icon} size={22} color={t.c.accent} />
              <Text v="caption">{a.label}</Text>
            </Pressable>
          ))}
        </View>
        {importing && <Text v="caption" muted style={{ marginTop: 8, textAlign: "center" }}>Uploading and extracting text…</Text>}

        <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
          <Stat label="Overdue" value={groups.overdue.length} danger={groups.overdue.length > 0} onPress={() => router.push("/tasks")} />
          <Stat label="Today" value={groups.today.length} onPress={() => router.push("/tasks")} />
          <Stat label="Notes" value={notes.length} onPress={() => router.push("/knowledge")} />
        </View>

        <SectionHeader title="Focus today" action={{ label: "All tasks", onPress: () => router.push("/tasks") }} />
        <Card padded={false}>
          {loading ? (
            <View style={{ padding: 16, gap: 10 }}><Skeleton /><Skeleton width="60%" /></View>
          ) : focus.length ? (
            focus.map((task, i) => (
              <Row
                key={task.id}
                title={task.title}
                subtitle={task.dueAt ? formatDue(task.dueAt) : null}
                last={i === focus.length - 1}
                onPress={() => router.push(`/task/${task.id}`)}
                left={
                  <Pressable
                    hitSlop={10}
                    accessibilityLabel="Complete task"
                    onPress={() => {
                      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                      void engine?.update("task", task.id, statusPatch("done"));
                    }}
                  >
                    <Ionicons name="ellipse-outline" size={24} color={groups.overdue.includes(task) ? t.c.danger : t.c.textSubtle} />
                  </Pressable>
                }
              />
            ))
          ) : (
            <Empty icon="sunny-outline" title="Nothing due today" body="Tasks due today or overdue will show up here." />
          )}
        </Card>

        {deadlines.length > 0 && (
          <>
            <SectionHeader title="Upcoming deadlines" />
            <Card padded={false}>
              {deadlines.map((d, i) => (
                <Row
                  key={`${d.kind}-${d.id}`}
                  title={d.title}
                  subtitle={`${d.kind === "project" ? "Project · " : ""}${formatDue(d.at)}`}
                  last={i === deadlines.length - 1}
                  onPress={() => router.push(d.kind === "task" ? `/task/${d.id}` : `/project/${d.id}`)}
                  left={<Ionicons name="calendar-outline" size={20} color={d.overdue ? t.c.danger : t.c.textMuted} />}
                />
              ))}
            </Card>
          </>
        )}

        <SectionHeader title="Recently edited" action={{ label: "Knowledge", onPress: () => router.push("/knowledge") }} />
        <Card padded={false}>
          {recent.length ? (
            recent.map((n, i) => (
              <Row key={n.id} title={n.title || "Untitled"} subtitle={`${timeAgo(n.updatedAt)} · ${excerpt(n.body, 80) || "Empty"}`} last={i === recent.length - 1} onPress={() => router.push(`/note/${n.id}`)} />
            ))
          ) : (
            <Empty icon="library-outline" title="Start your second brain" body="Capture a note, record a voice memo or scan a document. It syncs to your computer automatically." />
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value, danger, onPress }: { label: string; value: number; danger?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={{ flex: 1, padding: 14, borderRadius: 14, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}>
      <Text v="caption" muted>{label}</Text>
      <Text style={{ fontSize: 24, fontWeight: "700", marginTop: 2 }} color={danger ? t.c.danger : undefined}>{value}</Text>
    </Pressable>
  );
}
