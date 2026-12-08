"use client";
import { CheckSquare, FolderKanban, Home, MessageSquare, Plus, Search, Settings, StickyNote, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { searchLocal } from "@scout/core";
import type { Note, Project, Task } from "@scout/types";
import { Logo } from "@/components/logo";
import { QuickCapture } from "@/components/quick-capture";
import { SyncIndicator } from "@/components/sync-indicator";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd, Spinner } from "@/components/ui/misc";
import { uploadFiles } from "@/lib/actions";
import { isDesktop, onDesktopEvent, onNativeFileDrop } from "@/lib/desktop";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/assistant/", label: "Assistant", icon: MessageSquare },
  { href: "/notes/", label: "Knowledge", icon: StickyNote },
  { href: "/tasks/", label: "Tasks", icon: CheckSquare },
  { href: "/projects/", label: "Projects", icon: FolderKanban },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, ready, api, engine } = useScout();
  const router = useRouter();
  const pathname = usePathname();
  const [capture, setCapture] = useState<{ open: boolean; mode: "note" | "task" | "idea" }>({ open: false, mode: "note" });
  const [searchOpen, setSearchOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (ready && !user) router.replace("/login/");
  }, [ready, user, router]);

  // Keyboard shortcuts: Ctrl/⌘+K search, Ctrl/⌘+J capture, Ctrl/⌘+Shift+T new task, g+key navigation.
  useEffect(() => {
    let g = false;
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (mod && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setCapture({ open: true, mode: "note" });
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        setCapture({ open: true, mode: "task" });
      } else if (!typing && !mod) {
        if (g) {
          const map: Record<string, string> = { h: "/", a: "/assistant/", n: "/notes/", t: "/tasks/", p: "/projects/", s: "/settings/" };
          if (map[e.key]) router.push(map[e.key]!);
          g = false;
        } else if (e.key === "g") {
          g = true;
          setTimeout(() => (g = false), 800);
        } else if (e.key === "/") {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  // Desktop: global shortcut / tray → quick capture; native file drops → upload.
  useEffect(() => {
    const offs: Array<Promise<() => void>> = [
      onDesktopEvent("quick-capture", (mode) => setCapture({ open: true, mode: mode === "task" ? "task" : "note" })),
      onDesktopEvent("open-route", (route) => route && router.push(route)),
      onNativeFileDrop((files) => void uploadFiles(api, engine, files)),
    ];
    return () => offs.forEach((p) => void p.then((off) => off()));
  }, [api, engine, router]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (isDesktop()) return; // handled natively
      const files = [...e.dataTransfer.files];
      if (files.length) void uploadFiles(api, engine, files);
    },
    [api, engine],
  );

  if (!ready || !user) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div
      className="flex h-screen overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <aside className="hidden w-[232px] shrink-0 flex-col border-r border-border bg-surface md:flex">
        <div className="flex h-14 items-center gap-2.5 px-5 text-fg">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight">Scout Brain</span>
        </div>
        <div className="px-3">
          <button
            onClick={() => setCapture({ open: true, mode: "note" })}
            className="flex h-9 w-full items-center gap-2 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-fg hover:opacity-90"
          >
            <Plus className="size-4" /> Capture
            <span className="ml-auto text-[11px] opacity-70">Ctrl J</span>
          </button>
          <button
            onClick={() => setSearchOpen(true)}
            className="mt-2 flex h-9 w-full items-center gap-2 rounded-md border border-border px-3 text-[13px] text-muted hover:border-border-strong hover:text-fg"
          >
            <Search className="size-4" /> Search
            <span className="ml-auto"><Kbd>Ctrl K</Kbd></span>
          </button>
        </div>
        <nav className="mt-5 flex flex-col gap-0.5 px-3">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href.replace(/\/$/, ""));
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-md px-3 text-[13.5px] transition-colors",
                  active ? "bg-background font-medium text-fg" : "text-muted hover:bg-background hover:text-fg",
                )}
              >
                <Icon className={cn("size-4", active && "text-accent")} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-border p-3">
          <SyncIndicator />
          <Link href="/settings/" className="mt-1 flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-background">
            <span className="flex size-7 items-center justify-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{user.name}</span>
              <span className="block truncate text-[11px] text-subtle">{user.email}</span>
            </span>
            <Settings className="size-4 text-subtle" />
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Narrow windows get a compact top bar and bottom tabs */}
        <header className="flex h-12 items-center justify-between border-b border-border bg-surface px-4 md:hidden">
          <div className="flex items-center gap-2"><Logo size={18} /><span className="text-[14px] font-semibold">Scout Brain</span></div>
          <div className="flex items-center gap-1">
            <SyncIndicator compact />
            <button className="p-2 text-muted" onClick={() => setSearchOpen(true)} aria-label="Search"><Search className="size-4" /></button>
            <button className="p-2 text-accent" onClick={() => setCapture({ open: true, mode: "note" })} aria-label="Capture"><Plus className="size-5" /></button>
          </div>
        </header>
        <main className="scroll-thin min-h-0 flex-1 overflow-y-auto">{children}</main>
        <nav className="grid grid-cols-5 border-t border-border bg-surface md:hidden">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[10.5px]", pathname === href ? "text-accent" : "text-muted")}>
              <Icon className="size-5" />
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-accent/5 backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-accent bg-surface px-10 py-8 text-accent">
            <Upload className="size-6" />
            <p className="text-[14px] font-medium">Drop PDFs, images, audio or text to add them to your knowledge</p>
          </div>
        </div>
      )}

      <QuickCapture open={capture.open} initialMode={capture.mode} onOpenChange={(open) => setCapture((c) => ({ ...c, open }))} />
      <SearchPalette open={searchOpen} onOpenChange={setSearchOpen} />
    </div>
  );
}

function SearchPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { items: notes } = useRecords("note");
  const { items: tasks } = useRecords("task");
  const { items: projects } = useRecords("project");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);
  const hits = useMemo(
    () => (q.trim() ? searchLocal(q, { notes: notes as Note[], tasks: tasks as Task[], projects: projects as Project[] }, 12) : []),
    [q, notes, tasks, projects],
  );
  const go = (i: number) => {
    const h = hits[i];
    if (!h) return;
    onOpenChange(false);
    router.push(h.entity === "note" ? `/notes/?id=${h.id}` : h.entity === "task" ? `/tasks/?id=${h.id}` : `/projects/?id=${h.id}`);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Search everything" className="p-3">
      <Input
        autoFocus
        value={q}
        placeholder="Search notes, tasks, projects…"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setSel((s) => Math.min(s + 1, hits.length - 1));
          else if (e.key === "ArrowUp") setSel((s) => Math.max(s - 1, 0));
          else if (e.key === "Enter") go(sel);
        }}
        className="h-10"
      />
      <div className="mt-2 max-h-[50vh] overflow-y-auto">
        {q.trim() && !hits.length && <p className="px-2 py-6 text-center text-[13px] text-muted">No matches. Try fewer words.</p>}
        {hits.map((h, i) => (
          <button
            key={`${h.entity}-${h.id}`}
            onMouseEnter={() => setSel(i)}
            onClick={() => go(i)}
            className={cn("flex w-full flex-col items-start rounded-md px-3 py-2 text-left", i === sel && "bg-background")}
          >
            <span className="flex items-center gap-2 text-[13.5px] font-medium">
              <span className="text-[10px] uppercase tracking-wide text-subtle">{h.entity}</span>
              {h.title}
            </span>
            {h.snippet && <span className="line-clamp-1 text-[12px] text-muted">{h.snippet}</span>}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
