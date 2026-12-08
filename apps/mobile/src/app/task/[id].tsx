import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { statusPatch } from "@scout/core";
import type { Project, Task, TaskPriority, TaskStatus } from "@scout/types";
import { DateField } from "@/components/date-field";
import { StatusIcon } from "@/components/task-status";
import { Chip, Empty, IconButton, Text } from "@/components/ui";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

const STATUSES: Array<{ id: TaskStatus; label: string }> = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress" },
  { id: "done", label: "Done" },
];
const PRIORITIES = ["None", "Low", "Medium", "High"];

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const { items, loading } = useRecords("task");
  const { items: projects } = useRecords("project");
  const task = (items as Task[]).find((x) => x.id === id);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDetails(task.details);
    }
  }, [task?.title, task?.details]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!task) return loading ? null : <Empty icon="checkbox-outline" title="Task not found" body="It may have been deleted on another device." />;
  const update = (patch: Partial<Task>) => void engine?.update("task", task.id, patch);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: t.c.background }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <IconButton
              icon="trash-outline"
              label="Delete task"
              color={t.c.danger}
              onPress={() =>
                Alert.alert("Delete task?", "It will be removed from all your devices.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: async () => { await engine?.remove("task", task.id); router.back(); } },
                ])
              }
            />
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 22 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <Pressable hitSlop={10} onPress={() => update(statusPatch(task.status === "done" ? "todo" : "done"))} style={{ paddingTop: 4 }}>
            <StatusIcon task={task} size={28} />
          </Pressable>
          <TextInput
            value={title}
            onChangeText={setTitle}
            onEndEditing={() => title.trim() && title !== task.title && update({ title: title.trim() })}
            multiline
            style={{ flex: 1, fontSize: 22, fontWeight: "700", color: t.c.text }}
          />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {STATUSES.map((s) => <Chip key={s.id} label={s.label} active={task.status === s.id} onPress={() => update(statusPatch(s.id))} />)}
        </View>
        <View style={{ gap: 10 }}>
          <Text v="label" muted>Due</Text>
          <DateField value={task.dueAt} onChange={(dueAt) => update({ dueAt })} placeholder="No due date" />
        </View>
        <View style={{ gap: 10 }}>
          <Text v="label" muted>Reminder</Text>
          <DateField value={task.remindAt} onChange={(remindAt) => update({ remindAt })} placeholder="Before the due time (default)" icon="notifications-outline" />
        </View>
        <View style={{ gap: 10 }}>
          <Text v="label" muted>Priority</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {PRIORITIES.map((p, i) => <Chip key={p} label={p} active={task.priority === i} onPress={() => update({ priority: i as TaskPriority })} />)}
          </View>
        </View>
        {(projects as Project[]).length > 0 && (
          <View style={{ gap: 10 }}>
            <Text v="label" muted>Project</Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Chip label="None" active={!task.projectId} onPress={() => update({ projectId: null })} />
              {(projects as Project[]).map((p) => <Chip key={p.id} label={p.name} active={task.projectId === p.id} onPress={() => update({ projectId: p.id })} />)}
            </View>
          </View>
        )}
        <View style={{ gap: 10 }}>
          <Text v="label" muted>Details</Text>
          <TextInput
            value={details}
            onChangeText={setDetails}
            onEndEditing={() => details !== task.details && update({ details })}
            multiline
            placeholder="Notes, links, checklists…"
            placeholderTextColor={t.c.textSubtle}
            style={{ minHeight: 140, fontSize: 16, lineHeight: 23, color: t.c.text, textAlignVertical: "top", backgroundColor: t.c.surface, borderRadius: 12, padding: 14 }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
