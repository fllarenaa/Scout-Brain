import type { Project, Task, TaskData, TaskStatus } from "@scout/types";

export type DueBucket = "overdue" | "today" | "upcoming" | "someday" | "done";

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function dueBucket(task: Pick<Task, "status" | "dueAt">, now = new Date()): DueBucket {
  if (task.status === "done") return "done";
  if (!task.dueAt) return "someday";
  const due = new Date(task.dueAt);
  const today = startOfDay(now);
  const tomorrow = new Date(today.getTime() + 86_400_000);
  if (due < today) return "overdue";
  if (due < tomorrow) return "today";
  return "upcoming";
}

export function isOverdue(task: Pick<Task, "status" | "dueAt">, now = new Date()): boolean {
  return task.status !== "done" && !!task.dueAt && new Date(task.dueAt).getTime() < now.getTime();
}

const PRIORITY_ORDER = (t: Task) => -t.priority;

export function sortTasks(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const ad = a.dueAt ? Date.parse(a.dueAt) : Infinity;
    const bd = b.dueAt ? Date.parse(b.dueAt) : Infinity;
    if (ad !== bd) return ad - bd;
    const p = PRIORITY_ORDER(a) - PRIORITY_ORDER(b);
    if (p) return p;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function groupTasks(tasks: readonly Task[], now = new Date()): Record<DueBucket, Task[]> {
  const groups: Record<DueBucket, Task[]> = { overdue: [], today: [], upcoming: [], someday: [], done: [] };
  for (const t of sortTasks(tasks.filter((t) => !t.deleted))) groups[dueBucket(t, now)].push(t);
  groups.done.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
  return groups;
}

/** Returns the data patch for moving a task to a new status (keeps completedAt consistent). */
export function statusPatch(status: TaskStatus, now = new Date()): Pick<TaskData, "status" | "completedAt"> {
  return { status, completedAt: status === "done" ? now.toISOString() : null };
}

export function nextStatus(status: TaskStatus): TaskStatus {
  return status === "todo" ? "doing" : status === "doing" ? "done" : "todo";
}

export interface ProjectProgress {
  total: number;
  done: number;
  ratio: number;
  overdue: number;
}

export function projectProgress(project: Project, tasks: readonly Task[], now = new Date()): ProjectProgress {
  const own = tasks.filter((t) => !t.deleted && t.projectId === project.id);
  const done = own.filter((t) => t.status === "done").length;
  return {
    total: own.length,
    done,
    ratio: own.length ? done / own.length : 0,
    overdue: own.filter((t) => isOverdue(t, now)).length,
  };
}

/** Upcoming deadlines (tasks + projects) within `days`. */
export function upcomingDeadlines(
  tasks: readonly Task[],
  projects: readonly Project[],
  now = new Date(),
  days = 7,
): Array<{ kind: "task" | "project"; id: string; title: string; at: string; overdue: boolean }> {
  const horizon = now.getTime() + days * 86_400_000;
  const out: Array<{ kind: "task" | "project"; id: string; title: string; at: string; overdue: boolean }> = [];
  for (const t of tasks)
    if (!t.deleted && t.status !== "done" && t.dueAt && Date.parse(t.dueAt) <= horizon)
      out.push({ kind: "task", id: t.id, title: t.title, at: t.dueAt, overdue: Date.parse(t.dueAt) < now.getTime() });
  for (const p of projects)
    if (!p.deleted && p.status === "active" && p.deadline && Date.parse(p.deadline) <= horizon)
      out.push({ kind: "project", id: p.id, title: p.name, at: p.deadline, overdue: Date.parse(p.deadline) < now.getTime() });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** When a reminder for this task should fire, or null. Explicit remindAt wins over dueAt - lead. */
export function reminderTime(task: Pick<Task, "status" | "dueAt" | "remindAt" | "deleted">, leadMinutes: number): Date | null {
  if (task.deleted || task.status === "done") return null;
  if (task.remindAt) return new Date(task.remindAt);
  if (task.dueAt) return new Date(Date.parse(task.dueAt) - leadMinutes * 60_000);
  return null;
}
