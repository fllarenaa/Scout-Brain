"use client";
import { ArrowLeft, CalendarClock, FolderKanban, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { formatDue, fromLocalInput, isOverdue, nextStatus, PROJECT_COLORS, projectData, projectProgress, sortTasks, statusPatch, taskData, toLocalInput } from "@scout/core";
import type { Project, ProjectStatus, Task } from "@scout/types";
import { StatusIcon } from "@/components/task-bits";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge, Empty } from "@/components/ui/misc";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

const STATUS: ProjectStatus[] = ["active", "paused", "completed", "archived"];

export default function ProjectsPage() {
  return (
    <Suspense>
      <Projects />
    </Suspense>
  );
}

function Projects() {
  const params = useSearchParams();
  const { items: projects } = useRecords("project");
  const { items: tasks } = useRecords("task");
  const [creating, setCreating] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const selected = (projects as Project[]).find((p) => p.id === params.get("id"));
  if (selected) return <ProjectDetail project={selected} tasks={tasks as Task[]} />;

  const list = (projects as Project[])
    .filter((p) => showArchived || p.status !== "archived")
    .sort((a, b) => STATUS.indexOf(a.status) - STATUS.indexOf(b.status) || (a.deadline ?? "9").localeCompare(b.deadline ?? "9"));

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 md:px-10">
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-[24px] font-semibold tracking-tight">Projects</h1>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus /> New project</Button>
      </div>
      {list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const prog = projectProgress(p, tasks as Task[]);
            const late = p.deadline && p.status === "active" && Date.parse(p.deadline) < Date.now();
            return (
              <Link key={p.id} href={`/projects/?id=${p.id}`} className="rounded-lg border border-border bg-surface p-5 transition-colors hover:border-border-strong">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: p.color }} />
                  <span className="truncate text-[15px] font-medium">{p.name}</span>
                  {p.status !== "active" && <Badge className="ml-auto">{p.status}</Badge>}
                </div>
                <p className="mt-2 line-clamp-2 min-h-[2.6em] text-[12.5px] leading-relaxed text-muted">{p.description || "No description"}</p>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-background">
                  <div className="h-full rounded-full transition-all" style={{ width: `${prog.ratio * 100}%`, background: p.color }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[12px] text-muted">
                  <span>{prog.done}/{prog.total} tasks{prog.overdue ? <span className="text-danger"> · {prog.overdue} overdue</span> : null}</span>
                  {p.deadline && <span className={cn("flex items-center gap-1", late && "text-danger")}><CalendarClock className="size-3" />{formatDue(p.deadline)}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <Empty icon={<FolderKanban />} title="No projects" body="Projects group tasks toward a goal and track deadlines." action={<Button variant="primary" onClick={() => setCreating(true)}><Plus /> New project</Button>} />
      )}
      {(projects as Project[]).some((p) => p.status === "archived") && (
        <button className="mt-6 text-[12.5px] text-muted hover:text-fg" onClick={() => setShowArchived((s) => !s)}>{showArchived ? "Hide" : "Show"} archived</button>
      )}
      <NewProject open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function NewProject({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { engine } = useScout();
  const router = useRouter();
  const [name, setName] = useState("");
  const [deadline, setDeadline] = useState("");
  const [color, setColor] = useState<string>(PROJECT_COLORS[0]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New project">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const p = await engine?.create("project", projectData({ name: name.trim(), deadline: fromLocalInput(deadline), color }));
          setName("");
          setDeadline("");
          onOpenChange(false);
          if (p) router.push(`/projects/?id=${p.id}`);
        }}
      >
        <div><Label>Name</Label><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} required /></div>
        <div><Label>Deadline (optional)</Label><Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></div>
        <ColorPicker value={color} onChange={setColor} />
        <div className="flex justify-end"><Button type="submit" variant="primary" disabled={!name.trim()}>Create project</Button></div>
      </form>
    </Dialog>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div>
      <Label>Color</Label>
      <div className="flex gap-2">
        {PROJECT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            onClick={() => onChange(c)}
            className={cn("size-6 rounded-full ring-offset-2 ring-offset-surface", value === c && "ring-2 ring-fg/40")}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}

function ProjectDetail({ project, tasks }: { project: Project; tasks: Task[] }) {
  const { engine } = useScout();
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [desc, setDesc] = useState(project.description);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    setName(project.name);
    setDesc(project.description);
  }, [project.name, project.description]);
  const own = useMemo(() => sortTasks(tasks.filter((t) => t.projectId === project.id)), [tasks, project.id]);
  const prog = projectProgress(project, tasks);
  const update = (patch: Partial<Project>) => void engine?.update("project", project.id, patch);

  return (
    <div className="mx-auto max-w-3xl px-6 py-8 md:px-10">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/projects/" className="flex items-center gap-1.5 text-[13px] text-muted hover:text-fg"><ArrowLeft className="size-4" /> Projects</Link>
        <Button size="sm" variant="danger" onClick={async () => {
          if (!confirm("Delete this project? Its tasks are kept, without a project.")) return;
          for (const t of own) await engine?.update("task", t.id, { projectId: null });
          await engine?.remove("project", project.id);
          router.push("/projects/");
        }}><Trash2 /> Delete</Button>
      </div>
      <div className="flex items-center gap-3">
        <span className="size-3 shrink-0 rounded-full" style={{ background: project.color }} />
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== project.name && update({ name: name.trim() })} className="w-full bg-transparent text-[26px] font-semibold tracking-tight focus:outline-none" />
      </div>
      <Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== project.description && update({ description: desc })} placeholder="What is this project about?" className="mt-3 border-transparent bg-transparent px-0 hover:border-border focus:px-3" />
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div><Label>Status</Label><Select value={project.status} onChange={(e) => update({ status: e.target.value as ProjectStatus })}>{STATUS.map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)}</option>)}</Select></div>
        <div className="sm:col-span-2"><Label>Deadline</Label><Input type="datetime-local" value={toLocalInput(project.deadline)} onChange={(e) => update({ deadline: fromLocalInput(e.target.value) })} /></div>
      </div>
      <div className="mt-4"><ColorPicker value={project.color} onChange={(color) => update({ color })} /></div>

      <div className="mb-3 mt-10 flex items-center justify-between">
        <h2 className="text-[14px] font-semibold">Tasks <span className="font-normal text-muted">{prog.done}/{prog.total}</span></h2>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          await engine?.create("task", taskData({ title: draft.trim(), projectId: project.id }));
          setDraft("");
        }}
        className="mb-3 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 focus-within:border-accent"
      >
        <Plus className="size-4 text-subtle" />
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a task to this project" className="h-10 flex-1 bg-transparent text-[14px] focus:outline-none" />
      </form>
      <div className="rounded-lg border border-border bg-surface">
        {own.length ? own.map((t) => (
          <div key={t.id} className="flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-0">
            <button onClick={() => void engine?.update("task", t.id, statusPatch(nextStatus(t.status)))} aria-label="Change status"><StatusIcon status={t.status} /></button>
            <Link href={`/tasks/?id=${t.id}`} className={cn("min-w-0 flex-1 truncate text-[14px]", t.status === "done" && "text-subtle line-through")}>{t.title}</Link>
            {t.dueAt && <span className={cn("text-[12px]", isOverdue(t) ? "text-danger" : "text-muted")}>{formatDue(t.dueAt)}</span>}
          </div>
        )) : <p className="px-4 py-6 text-center text-[13px] text-muted">No tasks in this project yet.</p>}
      </div>
    </div>
  );
}
