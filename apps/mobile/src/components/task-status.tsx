import { Ionicons } from "@expo/vector-icons";
import type { Task } from "@scout/types";
import { useTheme } from "@/lib/theme";

export function StatusIcon({ task, size = 24 }: { task: Pick<Task, "status">; size?: number }) {
  const t = useTheme();
  if (task.status === "done") return <Ionicons name="checkmark-circle" size={size} color={t.c.success} />;
  if (task.status === "doing") return <Ionicons name="ellipse" size={size} color={t.c.accent} style={{ opacity: 0.85 }} />;
  return <Ionicons name="ellipse-outline" size={size} color={t.c.textSubtle} />;
}
