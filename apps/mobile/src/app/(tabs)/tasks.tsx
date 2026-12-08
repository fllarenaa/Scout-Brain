import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, SectionList, TextInput, View } from "react-native";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatDue, groupTasks, nextStatus, statusPatch, taskData, type DueBucket } from "@scout/core";
import type { Project, Task } from "@scout/types";
import { StatusIcon } from "@/components/task-status";
import { Chip, Empty, IconButton, Text } from "@/components/ui";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

const LABELS: Record<DueBucket, string> = { overdue: "Overdue", today: "Today", upcoming: "Upcoming", someday: "No date", done: "Completed" };

export default function Tasks() {
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const { items, loading } = useRecords("task");
  const { items: projects } = useRecords("project");
  const [draft, setDraft] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const projectById = new Map((projects as Project[]).map((p) => [p.id, p]));

  const sections = useMemo(() => {
    const g = groupTasks((items as Task[]).filter((x) => !projectId || x.projectId === projectId));
    return (Object.keys(LABELS) as DueBucket[])
      .filter((b) => g[b].length && (b !== "done" || showDone))
      .map((b) => ({ key: b, title: LABELS[b], data: g[b] }));
  }, [items, showDone, projectId]);
  const doneCount = (items as Task[]).filter((x) => x.status === "done").length;

  async function add() {
    if (!draft.trim()) return;
    await engine?.create("task", taskData({ title: draft.trim(), projectId }));
    setDraft("");
    void Haptics.selectionAsync();
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.c.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8, paddingTop: 6 }}>
        <Text v="title" style={{ flex: 1 }}>Tasks</Text>
        <IconButton icon="folder-open-outline" label="Projects" onPress={() => router.push("/projects")} />
        <IconButton icon="add-circle" size={30} color={t.c.accent} label="New task with details" onPress={() => router.push({ pathname: "/capture", params: { mode: "task" } })} />
      </View>
      <View style={{ marginHorizontal: 20, marginTop: 10, flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}>
        <Ionicons name="add" size={20} color={t.c.textSubtle} />
        <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={() => void add()} returnKeyType="done" blurOnSubmit={false} placeholder="Add a task" placeholderTextColor={t.c.textSubtle} style={{ flex: 1, fontSize: 16, color: t.c.text }} />
      </View>
      {(projects as Project[]).length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 20, paddingTop: 12 }}>
          <Chip label="All" active={!projectId} onPress={() => setProjectId(null)} />
          {(projects as Project[]).filter((p) => p.status === "active").slice(0, 6).map((p) => (
            <Chip key={p.id} label={p.name} active={projectId === p.id} onPress={() => setProjectId(p.id)} />
          ))}
        </View>
      )}
      <SectionList
        sections={sections}
        keyExtractor={(x) => x.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.c.accent} onRefresh={async () => { setRefreshing(true); await engine?.sync(); setRefreshing(false); }} />}
        renderSectionHeader={({ section }) => (
          <Text v="label" color={section.key === "overdue" ? t.c.danger : t.c.textMuted} style={{ marginTop: 22, marginBottom: 8 }}>
            {section.title}  <Text v="label" subtle>{section.data.length}</Text>
          </Text>
        )}
        renderItem={({ item, index, section }) => (
          <TaskRow task={item} first={index === 0} last={index === section.data.length - 1} overdue={section.key === "overdue"} project={item.projectId ? projectById.get(item.projectId) : undefined} />
        )}
        ListEmptyComponent={loading ? undefined : <Empty icon="checkmark-done-outline" title="All clear" body="Add a task above. Swipe right to complete, left to delete." />}
        ListFooterComponent={
          doneCount ? (
            <Pressable onPress={() => setShowDone((s) => !s)} style={{ paddingVertical: 20, alignItems: "center" }}>
              <Text v="small" color={t.c.accent}>{showDone ? "Hide completed" : `Show ${doneCount} completed`}</Text>
            </Pressable>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

function TaskRow({ task, first, last, overdue, project }: { task: Task; first: boolean; last: boolean; overdue: boolean; project?: Project }) {
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const ref = useRef<SwipeableMethods>(null);
  const radius = { borderTopLeftRadius: first ? 14 : 0, borderTopRightRadius: first ? 14 : 0, borderBottomLeftRadius: last ? 14 : 0, borderBottomRightRadius: last ? 14 : 0 };
  const action = (color: string, icon: "checkmark" | "trash-outline" | "arrow-undo", align: "flex-start" | "flex-end") => (
    <View style={{ flex: 1, backgroundColor: color, justifyContent: "center", alignItems: align, paddingHorizontal: 24, ...radius }}>
      <Ionicons name={icon} size={24} color="#fff" />
    </View>
  );
  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={1.6}
      leftThreshold={70}
      rightThreshold={70}
      renderLeftActions={() => action(t.c.success, task.status === "done" ? "arrow-undo" : "checkmark", "flex-start")}
      renderRightActions={() => action(t.c.danger, "trash-outline", "flex-end")}
      onSwipeableOpen={(dir) => {
        ref.current?.close();
        if (dir === "left") {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          void engine?.update("task", task.id, statusPatch(task.status === "done" ? "todo" : "done"));
        } else {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          void engine?.remove("task", task.id);
        }
      }}
    >
      <Pressable
        onPress={() => router.push(`/task/${task.id}`)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 58, paddingVertical: 10, backgroundColor: pressed ? t.c.background : t.c.surface, borderBottomWidth: last ? 0 : 0.5, borderColor: t.c.border, ...radius })}
      >
        <Pressable
          hitSlop={12}
          accessibilityLabel={`Status ${task.status}. Tap to change`}
          onPress={() => {
            void Haptics.selectionAsync();
            void engine?.update("task", task.id, statusPatch(nextStatus(task.status)));
          }}
        >
          <StatusIcon task={task} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={task.status === "done" ? { textDecorationLine: "line-through" } : undefined} muted={task.status === "done"}>{task.title}</Text>
          {(project || task.dueAt) && (
            <View style={{ flexDirection: "row", gap: 10, marginTop: 3 }}>
              {task.dueAt && <Text v="caption" color={overdue ? t.c.danger : t.c.textMuted}>{formatDue(task.dueAt)}</Text>}
              {project && <Text v="caption" color={project.color} numberOfLines={1}>● {project.name}</Text>}
            </View>
          )}
        </View>
        {task.priority >= 2 && <Ionicons name="flag" size={14} color={task.priority === 3 ? t.c.danger : t.c.warning} />}
        {task.remindAt && <Ionicons name="notifications-outline" size={14} color={t.c.textSubtle} />}
      </Pressable>
    </ReanimatedSwipeable>
  );
}
