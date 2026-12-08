import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { formatDue, PROJECT_COLORS, projectData, projectProgress } from "@scout/core";
import type { Project, Task } from "@scout/types";
import { Badge, Button, Empty, Input, Text } from "@/components/ui";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function Projects() {
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const { items: projects } = useRecords("project");
  const { items: tasks } = useRecords("task");
  const [name, setName] = useState("");
  const list = [...(projects as Project[])].sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || (a.deadline ?? "9").localeCompare(b.deadline ?? "9"));

  return (
    <FlatList
      style={{ backgroundColor: t.c.background }}
      data={list}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ padding: 20, gap: 12 }}
      ListHeaderComponent={
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
          <View style={{ flex: 1 }}><Input value={name} onChangeText={setName} placeholder="New project name" onSubmitEditing={() => name.trim() && void engine?.create("project", projectData({ name: name.trim(), color: PROJECT_COLORS[list.length % PROJECT_COLORS.length] })).then(() => setName(""))} returnKeyType="done" /></View>
          <Button title="Add" disabled={!name.trim()} onPress={() => void engine?.create("project", projectData({ name: name.trim(), color: PROJECT_COLORS[list.length % PROJECT_COLORS.length] })).then(() => setName(""))} />
        </View>
      }
      ListEmptyComponent={<Empty icon="folder-open-outline" title="No projects yet" body="Projects group tasks toward a goal and track deadlines." />}
      renderItem={({ item: p }) => {
        const prog = projectProgress(p, tasks as Task[]);
        return (
          <Pressable onPress={() => router.push(`/project/${p.id}`)} style={{ padding: 16, borderRadius: 14, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color }} />
              <Text style={{ flex: 1, fontWeight: "600" }} numberOfLines={1}>{p.name}</Text>
              {p.status !== "active" && <Badge label={p.status} />}
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: t.c.background, overflow: "hidden" }}>
              <View style={{ width: `${prog.ratio * 100}%`, height: "100%", backgroundColor: p.color }} />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text v="caption" muted>{prog.done}/{prog.total} tasks{prog.overdue ? ` · ${prog.overdue} overdue` : ""}</Text>
              {p.deadline && <Text v="caption" muted>{formatDue(p.deadline)}</Text>}
            </View>
          </Pressable>
        );
      }}
    />
  );
}
