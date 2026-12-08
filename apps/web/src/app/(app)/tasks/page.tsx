"use client";
import { Bell, Flag, ListTodo, Plus, Trash2, X } from "lucide-react";
import { PRIORITY_COLOR, PRIORITY_LABEL, StatusIcon } from "@/components/task-bits";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { formatDue, fromLocalInput, groupTasks, nextStatus, statusPatch, taskData, toLocalInput, type DueBucket } from "@scout/core";
import type { Project, Task, TaskPriority, TaskStatus } from "@scout/types";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Empty, Skeleton } from "@/components/ui/misc";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

const BUCKETS: Array<{ id: DueBucket; label: string }> = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "someday", label: "No date" },
  { id: "done", label: "Completed" },
];


export default function TasksPage() {
  return (
    <Suspense>
      <Tasks />
    </Suspense>
  );
}

function Tasks() {
  const params = useSearchParams();
  const router = useRouter();
  const { engine } = useScout();
  const { items, loading } = useRecords("task");
  const { items: projects } = useRecords("project");
  const [projectFilter, setProjectFilter] = useState(params.get("project") ?? "");
  const [draft, setDraft] = useState("");
  const [showDone, setShowDone] = useState(false);
  const tasks = (items as Task[]).filter((t) => !projectFilter || t.projectId === projectFilter);
  const groups = useMemo(() => groupTasks(tasks), [tasks]);
  const selected = (items as Task[]).find((t) => t.id === params.get("id")) ?? null;
  const projectName = new Map((projects as Project[]).map((p) => [p.id, p]));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || !engine) return;
    // "Buy milk tomorrow" / "… today" sets a due date.
    let title = draft.trim();
    let dueAt: string | null = null;
    const m = title.match(/\s+(today|tomorrow|hoje|amanhã|amanha)$/i);
    if (m) {
      const d = new Date();
      if (/tomorrow|amanh/i.test(m[1]!)) d.setDate(d.getDate() + 1);
      d.setHours(18, 0, 0, 0);
      dueAt = d.toISOString();
      title = title.slice(0, m.index);
    }
    await engine.create("task", taskData({ title, dueAt, projectId: projectFilter || null }));
    setDraft("");
  }

  return (
    <div className="flex h-full">
      <div className="scroll-thin min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-6 py-10 md:px-10">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[24px] font-semibold tracking-tight">Tasks</h1>
            <Select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="w-auto">
              <option value="">All projects</option>
              {(projects as Project[]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <form onSubmit={add} className="mb-8 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 focus-within:border-accent">
            <Plus className="size-4 text-subtle" />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder='Add a task — try "Call the bank tomorrow"'
              className="h-11 flex-1 bg-transparent text-[14px] placeholder:text-subtle focus:outline-none"
            />
          </form>

          {loading ? (
            <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : !tasks.length ? (
            <Empty icon={<ListTodo />} title="No tasks yet" body="Add one above. Tasks sync to your phone, where you'll get reminders." />
          ) : (
            BUCKETS.filter((b) => groups[b.id].length && (b.id !== "done" || showDone)).map((b) => (
              <section key={b.id} className="mb-8">
                <h2 className={cn("mb-2 text-[12px] font-medium", b.id === "overdue" ? "text-danger" : "text-muted")}>
                  {b.label} <span className="text-subtle">{groups[b.id].length}</span>
                </h2>
                <div className="rounded-lg border border-border bg-surface">
                  {groups[b.id].map((t) => (
                    <div
                      key={t.id}
                      className={cn("group flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-0", selected?.id === t.id && "bg-accent-soft/60")}
                    >
                      <button
                        onClick={() => void engine?.update("task", t.id, statusPatch(nextStatus(t.status)))}
                        aria-label={`Status: ${t.status}. Click to change`}
                        title={t.status === "todo" ? "Start" : t.status === "doing" ? "Complete" : "Reopen"}
                        className="rounded-full p-0.5 hover:bg-background"
                      >
                        <StatusIcon status={t.status} />
                      </button>
                      <button onClick={() => router.push(`/tasks/?id=${t.id}`)} className="min-w-0 flex-1 text-left">
                        <span className={cn("block truncate text-[14px]", t.status === "done" && "text-subtle line-through")}>{t.title}</span>
                        {(t.projectId || t.details) && (
                          <span className="block truncate text-[12px] text-subtle">
                            {t.projectId && projectName.get(t.projectId) ? (
                              <span className="mr-2" style={{ color: projectName.get(t.projectId)!.color }}>● {projectName.get(t.projectId)!.name}</span>
                            ) : null}
                            {t.details.split("\n")[0]}
                          </span>
                        )}
                      </button>
                      {t.priority > 0 && <Flag className={cn("size-3.5", PRIORITY_COLOR[t.priority])} />}
                      {t.remindAt && <Bell className="size-3.5 text-subtle" />}
                      {t.dueAt && <span className={cn("text-[12px] tabular-nums", b.id === "overdue" ? "text-danger" : "text-muted")}>{formatDue(t.dueAt)}</span>}
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
          {groups.done.length > 0 && (
            <button onClick={() => setShowDone((s) => !s)} className="text-[12.5px] text-muted hover:text-fg">
              {showDone ? "Hide" : "Show"} {groups.done.length} completed
            </button>
          )}
        </div>
      </div>
      {selected && <TaskDetail key={selected.id} task={selected} projects={projects as Project[]} onClose={() => router.push("/tasks/")} />}
    </div>
  );
}

function TaskDetail({ task, projects, onClose }: { task: Task; projects: Project[]; onClose: () => void }) {
  const { engine } = useScout();
  const [title, setTitle] = useState(task.title);
  const [details, setDetails] = useState(task.details);
  useEffect(() => {
    setTitle(task.title);
    setDetails(task.details);
  }, [task.title, task.details]);
  const update = (patch: Partial<Task>) => void engine?.update("task", task.id, patch);

  return (
    <aside className="fixed inset-0 z-30 flex w-full flex-col border-l border-border bg-surface md:static md:w-[380px]">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <span className="text-[12px] text-muted">Task</span>
        <div className="flex gap-1">
          <Button size="icon" variant="danger" title="Delete" onClick={async () => {
            if (confirm("Delete this task on all devices?")) {
              await engine?.remove("task", task.id);
              onClose();
            }
          }}><Trash2 /></Button>
          <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close"><X /></Button>
        </div>
      </div>
      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto p-5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== task.title && update({ title: title.trim() })}
          className="w-full bg-transparent text-[18px] font-semibold tracking-tight focus:outline-none"
        />
        <div className="grid grid-cols-3 gap-1 rounded-md bg-background p-1">
          {(["todo", "doing", "done"] as TaskStatus[]).map((s) => (
            <button
              key={s}
              onClick={() => update(statusPatch(s))}
              className={cn("flex items-center justify-center gap-1.5 rounded-[7px] py-1.5 text-[12.5px]", task.status === s ? "bg-surface font-medium shadow-sm" : "text-muted")}
            >
              <StatusIcon status={s} className="size-3.5" /> {s === "todo" ? "To do" : s === "doing" ? "In progress" : "Done"}
            </button>
          ))}
        </div>
        <div>
          <Label>Due</Label>
          <Input type="datetime-local" value={toLocalInput(task.dueAt)} onChange={(e) => update({ dueAt: fromLocalInput(e.target.value) })} />
        </div>
        <div>
          <Label>Reminder</Label>
          <Input type="datetime-local" value={toLocalInput(task.remindAt)} onChange={(e) => update({ remindAt: fromLocalInput(e.target.value) })} />
          <p className="mt-1 text-[11.5px] text-subtle">Without a reminder time, you're notified before the due time (set the lead time in Settings).</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Priority</Label>
            <Select value={task.priority} onChange={(e) => update({ priority: Number(e.target.value) as TaskPriority })}>
              {PRIORITY_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
            </Select>
          </div>
          <div>
            <Label>Project</Label>
            <Select value={task.projectId ?? ""} onChange={(e) => update({ projectId: e.target.value || null })}>
              <option value="">None</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
        </div>
        <div>
          <Label>Details</Label>
          <Textarea rows={8} value={details} onChange={(e) => setDetails(e.target.value)} onBlur={() => details !== task.details && update({ details })} placeholder="Notes, links, checklists…" />
        </div>
      </div>
    </aside>
  );
}
