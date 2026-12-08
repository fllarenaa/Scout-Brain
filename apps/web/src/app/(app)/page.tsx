"use client";
import { ArrowRight, CalendarClock, Circle, CircleCheck, Pin, Sparkles, StickyNote } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { excerpt, formatDue, greeting, groupTasks, statusPatch, timeAgo, upcomingDeadlines } from "@scout/core";
import type { Note, Project, Task } from "@scout/types";
import { Button } from "@/components/ui/button";
import { Badge, Empty, SectionTitle, Skeleton, Spinner } from "@/components/ui/misc";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const { user, engine, api } = useScout();
  const { items: notes, loading } = useRecords("note");
  const { items: tasks } = useRecords("task");
  const { items: projects } = useRecords("project");
  const [summary, setSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  const groups = useMemo(() => groupTasks(tasks as Task[]), [tasks]);
  const focus = [...groups.overdue, ...groups.today].slice(0, 8);
  const deadlines = useMemo(() => upcomingDeadlines(tasks as Task[], projects as Project[], new Date(), 14).slice(0, 6), [tasks, projects]);
  const recent = useMemo(() => [...(notes as Note[])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6), [notes]);
  const pinned = (notes as Note[]).filter((n) => n.pinned).slice(0, 4);

  async function brief() {
    setSummarizing(true);
    try {
      setSummary((await api.ai.summary(true)).summary);
    } catch (e) {
      setSummary(`Couldn't create a briefing: ${(e as Error).message}`);
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 md:px-10">
      <header className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight">{greeting()}, {user?.name.split(" ")[0]}</h1>
        </div>
        <Button variant="secondary" onClick={() => void brief()} disabled={summarizing}>
          {summarizing ? <Spinner /> : <Sparkles />} Daily briefing
        </Button>
      </header>

      {summary && (
        <div className="mb-8 rounded-lg border border-accent/20 bg-accent-soft px-5 py-4 text-[14px] leading-relaxed">
          <Sparkles className="mb-1 inline size-4 text-accent" /> {summary}
        </div>
      )}

      <div className="mb-10 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Overdue" value={groups.overdue.length} tone={groups.overdue.length ? "danger" : undefined} href="/tasks/" />
        <Stat label="Due today" value={groups.today.length} href="/tasks/" />
        <Stat label="Notes" value={notes.length} href="/notes/" />
        <Stat label="Active projects" value={(projects as Project[]).filter((p) => p.status === "active").length} href="/projects/" />
      </div>

      <div className="grid gap-10 lg:grid-cols-[1.25fr_1fr]">
        <section>
          <SectionTitle right={<Link href="/tasks/" className="text-[12px] text-muted hover:text-fg">All tasks</Link>}>Focus today</SectionTitle>
          <div className="rounded-lg border border-border bg-surface">
            {loading ? (
              <div className="space-y-3 p-4"><Skeleton className="h-5" /><Skeleton className="h-5 w-2/3" /></div>
            ) : focus.length ? (
              focus.map((t) => (
                <div key={t.id} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0">
                  <button
                    aria-label="Complete task"
                    onClick={() => void engine?.update("task", t.id, statusPatch("done"))}
                    className="text-subtle hover:text-success"
                  >
                    <Circle className="size-[18px]" />
                  </button>
                  <Link href={`/tasks/?id=${t.id}`} className="min-w-0 flex-1 truncate text-[14px]">{t.title}</Link>
                  {t.dueAt && <span className={cn("text-[12px]", groups.overdue.includes(t) ? "text-danger" : "text-muted")}>{formatDue(t.dueAt)}</span>}
                </div>
              ))
            ) : (
              <Empty icon={<CircleCheck />} title="Nothing due today" body="Tasks with a due date of today or earlier show up here." />
            )}
          </div>

          <div className="mt-10">
            <SectionTitle right={<Link href="/notes/" className="text-[12px] text-muted hover:text-fg">Knowledge</Link>}>Recently edited</SectionTitle>
            {recent.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {recent.map((n) => (
                  <Link key={n.id} href={`/notes/?id=${n.id}`} className="group rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-medium">{n.title || "Untitled"}</p>
                      {n.kind !== "note" && <Badge className="ml-auto shrink-0">{n.kind}</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">{excerpt(n.body) || "Empty note"}</p>
                    <p className="mt-2 text-[11px] text-subtle">{timeAgo(n.updatedAt)}</p>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-surface">
                <Empty icon={<StickyNote />} title="Your knowledge starts here" body="Press Ctrl J to capture a note, or drop a PDF anywhere in this window." />
              </div>
            )}
          </div>
        </section>

        <section className="space-y-10">
          <div>
            <SectionTitle>Upcoming deadlines</SectionTitle>
            <div className="rounded-lg border border-border bg-surface">
              {deadlines.length ? (
                deadlines.map((d) => (
                  <Link
                    key={`${d.kind}-${d.id}`}
                    href={d.kind === "task" ? `/tasks/?id=${d.id}` : `/projects/?id=${d.id}`}
                    className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0 hover:bg-background"
                  >
                    <CalendarClock className={cn("size-4", d.overdue ? "text-danger" : "text-subtle")} />
                    <span className="min-w-0 flex-1 truncate text-[13.5px]">{d.title}</span>
                    {d.kind === "project" && <Badge tone="accent">project</Badge>}
                    <span className={cn("text-[12px]", d.overdue ? "text-danger" : "text-muted")}>{formatDue(d.at)}</span>
                  </Link>
                ))
              ) : (
                <p className="px-4 py-6 text-center text-[13px] text-muted">No deadlines in the next two weeks.</p>
              )}
            </div>
          </div>
          {pinned.length > 0 && (
            <div>
              <SectionTitle>Pinned</SectionTitle>
              <div className="space-y-2">
                {pinned.map((n) => (
                  <Link key={n.id} href={`/notes/?id=${n.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13.5px] hover:bg-surface">
                    <Pin className="size-3.5 text-accent" /> {n.title || "Untitled"}
                  </Link>
                ))}
              </div>
            </div>
          )}
          <Link href="/assistant/" className="flex items-center justify-between rounded-lg border border-border bg-surface p-4 hover:border-border-strong">
            <span>
              <span className="block text-[14px] font-medium">Ask your knowledge</span>
              <span className="text-[12.5px] text-muted">Answers cite the notes they came from.</span>
            </span>
            <ArrowRight className="size-4 text-muted" />
          </Link>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, tone, href }: { label: string; value: number; tone?: "danger"; href: string }) {
  return (
    <Link href={href} className="rounded-lg border border-border bg-surface px-4 py-3.5 transition-colors hover:border-border-strong">
      <p className="text-[12px] text-muted">{label}</p>
      <p className={cn("mt-1 text-[24px] font-semibold tabular-nums tracking-tight", tone === "danger" && "text-danger")}>{value}</p>
    </Link>
  );
}
