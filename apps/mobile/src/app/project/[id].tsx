import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, TextInput, View } from "react-native";
import { formatDue, isOverdue, nextStatus, PROJECT_COLORS, projectProgress, sortTasks, statusPatch, taskData } from "@scout/core";
import type { Project, ProjectStatus, Task } from "@scout/types";
import { DateField } from "@/components/date-field";
import { StatusIcon } from "@/components/task-status";
import { Card, Chip, Empty, IconButton, Input, Row, SectionHeader, Text } from "@/components/ui";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

const STATUSES: ProjectStatus[] = ["active", "paused", "completed", "archived"];

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const { items: projects, loading } = useRecords("project");
  const { items: tasks } = useRecords("task");
  const project = (projects as Project[]).find((p) => p.id === id);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (project) {
      setName(project.name);
      setDesc(project.description);
    }
  }, [project?.name, project?.description]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = useMemo(() => sortTasks((tasks as Task[]).filter((x) => x.projectId === id)), [tasks, id]);

  if (!project) return loading ? null : <Empty icon="folder-open-outline" title="Project not found" body="It may have been deleted on another device." />;
  const update = (patch: Partial<Project>) => void engine?.update("project", project.id, patch);
  const prog = projectProgress(project, tasks as Task[]);

  return (
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
      <Stack.Screen
        options={{
          title: "",
          headerRight: () => (
            <IconButton
              icon="trash-outline"
              color={t.c.danger}
              label="Delete project"
              onPress={() =>
                Alert.alert("Delete project?", "Its tasks are kept, without a project.", [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                      for (const x of own) await engine?.update("task", x.id, { projectId: null });
                      await engine?.remove("project", project.id);
                      router.back();
                    },
                  },
                ])
              }
            />
          ),
        }}
      />
      <TextInput value={name} onChangeText={setName} onEndEditing={() => name.trim() && name !== project.name && update({ name: name.trim() })} style={{ fontSize: 26, fontWeight: "700", color: t.c.text }} />
      <TextInput value={desc} onChangeText={setDesc} onEndEditing={() => desc !== project.description && update({ description: desc })} multiline placeholder="What is this project about?" placeholderTextColor={t.c.textSubtle} style={{ fontSize: 16, color: t.c.textMuted, marginTop: 6 }} />
      <Text v="caption" muted style={{ marginTop: 10 }}>{prog.done}/{prog.total} tasks done{project.deadline ? ` · deadline ${formatDue(project.deadline)}` : ""}</Text>

      <SectionHeader title="Status" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {STATUSES.map((s) => <Chip key={s} label={s[0]!.toUpperCase() + s.slice(1)} active={project.status === s} onPress={() => update({ status: s })} />)}
      </View>
      <SectionHeader title="Deadline" />
      <DateField value={project.deadline} onChange={(deadline) => update({ deadline })} placeholder="No deadline" />
      <SectionHeader title="Color" />
      <View style={{ flexDirection: "row", gap: 12 }}>
        {PROJECT_COLORS.map((c) => (
          <Pressable key={c} onPress={() => update({ color: c })} accessibilityLabel={`Color ${c}`} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: project.color === c ? 3 : 0, borderColor: t.c.text }} />
        ))}
      </View>

      <SectionHeader title="Tasks" />
      <View style={{ marginBottom: 10 }}>
        <Input value={draft} onChangeText={setDraft} placeholder="Add a task to this project" returnKeyType="done" onSubmitEditing={() => draft.trim() && void engine?.create("task", taskData({ title: draft.trim(), projectId: project.id })).then(() => setDraft(""))} />
      </View>
      <Card padded={false}>
        {own.length ? (
          own.map((x, i) => (
            <Row
              key={x.id}
              title={x.title}
              subtitle={x.dueAt ? formatDue(x.dueAt) : null}
              last={i === own.length - 1}
              onPress={() => router.push(`/task/${x.id}`)}
              left={<Pressable hitSlop={10} onPress={() => void engine?.update("task", x.id, statusPatch(nextStatus(x.status)))}><StatusIcon task={x} /></Pressable>}
              right={isOverdue(x) ? <Text v="caption" color={t.c.danger}>overdue</Text> : undefined}
            />
          ))
        ) : (
          <Text v="small" muted style={{ padding: 16, textAlign: "center" }}>No tasks yet.</Text>
        )}
      </Card>
    </ScrollView>
  );
}
