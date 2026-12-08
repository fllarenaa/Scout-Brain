"use client";
import { ArrowLeft, Eye, FileText, Folder, FolderPlus, Lightbulb, Link2, MessageSquare, Mic, Paperclip, PenLine, Pin, Plus, StickyNote, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { allTags, backlinks, collectionData, excerpt, extractTags, noteData, normalizeTitle, outgoingLinks, relatedNotes, searchLocal, timeAgo } from "@scout/core";
import type { Collection, Note } from "@scout/types";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Badge, Empty, Skeleton } from "@/components/ui/misc";
import { uploadFiles } from "@/lib/actions";
import { openExternal } from "@/lib/desktop";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

type Filter = { kind: "all" | "pinned" | "idea" | "document" | "voice" } | { kind: "collection"; id: string };

export default function NotesPage() {
  return (
    <Suspense>
      <Notes />
    </Suspense>
  );
}

function Notes() {
  const params = useSearchParams();
  const router = useRouter();
  const selectedId = params.get("id");
  const { engine, api } = useScout();
  const { items, loading } = useRecords("note");
  const { items: collections } = useRecords("collection");
  const notes = items as Note[];
  const [filter, setFilter] = useState<Filter>({ kind: "all" });
  const [q, setQ] = useState("");
  const [newCollection, setNewCollection] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    let list = notes;
    if (filter.kind === "pinned") list = list.filter((n) => n.pinned);
    else if (filter.kind === "collection") list = list.filter((n) => n.collectionId === filter.id);
    else if (filter.kind !== "all") list = list.filter((n) => n.kind === filter.kind);
    if (q.trim()) {
      const ids = new Map(searchLocal(q, { notes: list, tasks: [], projects: [] }, 200).map((h, i) => [h.id, i]));
      return list.filter((n) => ids.has(n.id)).sort((a, b) => ids.get(a.id)! - ids.get(b.id)!);
    }
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  }, [notes, filter, q]);

  const selected = notes.find((n) => n.id === selectedId) ?? null;

  async function createNote() {
    if (!engine) return;
    const n = await engine.create("note", noteData({ collectionId: filter.kind === "collection" ? filter.id : null, kind: filter.kind === "idea" ? "idea" : "note" }));
    router.push(`/notes/?id=${n.id}`);
  }

  const filters: Array<{ f: Filter; label: string; icon: React.ReactNode; count: number }> = [
    { f: { kind: "all" }, label: "All notes", icon: <StickyNote />, count: notes.length },
    { f: { kind: "pinned" }, label: "Pinned", icon: <Pin />, count: notes.filter((n) => n.pinned).length },
    { f: { kind: "idea" }, label: "Ideas", icon: <Lightbulb />, count: notes.filter((n) => n.kind === "idea").length },
    { f: { kind: "document" }, label: "Documents", icon: <FileText />, count: notes.filter((n) => n.kind === "document").length },
    { f: { kind: "voice" }, label: "Voice", icon: <Mic />, count: notes.filter((n) => n.kind === "voice").length },
  ];
  const same = (a: Filter, b: Filter) => a.kind === b.kind && (a.kind !== "collection" || (b.kind === "collection" && a.id === b.id));

  return (
    <div className="flex h-full">
      {/* Collections */}
      <div className="hidden w-[200px] shrink-0 flex-col border-r border-border px-3 py-5 xl:flex">
        {filters.map(({ f, label, icon, count }) => (
          <FilterRow key={label} active={same(filter, f)} onClick={() => setFilter(f)} icon={icon} label={label} count={count} />
        ))}
        <div className="mb-1 mt-6 flex items-center justify-between px-2">
          <span className="text-[11.5px] font-medium text-subtle">Collections</span>
          <button onClick={() => setNewCollection(true)} className="text-subtle hover:text-fg" aria-label="New collection"><FolderPlus className="size-3.5" /></button>
        </div>
        {(collections as Collection[]).map((c) => (
          <FilterRow
            key={c.id}
            active={filter.kind === "collection" && filter.id === c.id}
            onClick={() => setFilter({ kind: "collection", id: c.id })}
            icon={<Folder />}
            label={c.name}
            count={notes.filter((n) => n.collectionId === c.id).length}
          />
        ))}
        {!collections.length && <p className="px-2 text-[12px] text-subtle">Group related notes into collections.</p>}
      </div>

      {/* List */}
      <div className={cn("w-full shrink-0 flex-col border-r border-border md:w-[320px]", selected ? "hidden md:flex" : "flex")}>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter notes…" className="h-8" />
          <Button size="icon" variant="ghost" onClick={() => fileRef.current?.click()} title="Import files"><Paperclip /></Button>
          <Button size="icon" variant="primary" onClick={() => void createNote()} title="New note"><Plus /></Button>
          <input
            ref={fileRef}
            hidden
            type="file"
            multiple
            accept=".pdf,image/*,audio/*,.txt,.md"
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              const ids = await uploadFiles(api, engine, files, { collectionId: filter.kind === "collection" ? filter.id : null });
              if (ids[0]) router.push(`/notes/?id=${ids[0]}`);
            }}
          />
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto">
          {loading ? (
            <div className="space-y-4 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : visible.length ? (
            visible.map((n) => (
              <Link
                key={n.id}
                href={`/notes/?id=${n.id}`}
                className={cn("block border-b border-border px-4 py-3 hover:bg-surface", n.id === selectedId && "bg-surface")}
              >
                <div className="flex items-center gap-1.5">
                  {n.pinned && <Pin className="size-3 shrink-0 text-accent" />}
                  {n.kind === "idea" && <Lightbulb className="size-3 shrink-0 text-warning" />}
                  {n.kind === "document" && <FileText className="size-3 shrink-0 text-muted" />}
                  {n.kind === "voice" && <Mic className="size-3 shrink-0 text-muted" />}
                  <span className="truncate text-[13.5px] font-medium">{n.title || "Untitled"}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted">{excerpt(n.body, 120) || "Empty note"}</p>
                <p className="mt-1 text-[11px] text-subtle">{timeAgo(n.updatedAt)}</p>
              </Link>
            ))
          ) : (
            <Empty
              icon={<StickyNote />}
              title={q ? "No matching notes" : "No notes here yet"}
              body={q ? "Try a different word." : "Create a note, or import PDFs, photos and voice recordings."}
              action={!q && <Button variant="primary" onClick={() => void createNote()}><Plus /> New note</Button>}
            />
          )}
        </div>
      </div>

      {/* Editor */}
      <div className={cn("min-w-0 flex-1", !selected && "hidden md:block")}>
        {selected ? (
          <NoteEditor key={selected.id} note={selected} notes={notes} collections={collections as Collection[]} />
        ) : (
          <div className="flex h-full items-center justify-center text-[13px] text-subtle">Select a note or press Ctrl J to capture one.</div>
        )}
      </div>

      <NewCollectionDialog open={newCollection} onOpenChange={setNewCollection} />
    </div>
  );
}

function FilterRow({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      className={cn("flex h-8 items-center gap-2 rounded-md px-2 text-[13px] [&_svg]:size-3.5", active ? "bg-surface font-medium text-fg" : "text-muted hover:text-fg")}
    >
      {icon}
      <span className="truncate">{label}</span>
      <span className="ml-auto text-[11px] tabular-nums text-subtle">{count}</span>
    </button>
  );
}

function NoteEditor({ note, notes, collections }: { note: Note; notes: Note[]; collections: Collection[] }) {
  const { engine, api } = useScout();
  const router = useRouter();
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [preview, setPreview] = useState(note.body.length > 0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);

  // Accept remote updates (another device) when not mid-edit.
  useEffect(() => {
    if (!dirty.current) {
      setTitle(note.title);
      setBody(note.body);
    }
  }, [note.title, note.body]);

  const save = (patch: Partial<Note>) => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const t = patch.title ?? title;
      const b = patch.body ?? body;
      await engine?.update("note", note.id, { title: t, body: b, tags: [...new Set([...note.tags.filter((x) => b.includes(`#${x}`)), ...extractTags(b)])] });
      dirty.current = false;
    }, 450);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const byTitle = useMemo(() => new Map(notes.map((n) => [normalizeTitle(n.title), n.id])), [notes]);
  const back = useMemo(() => backlinks(notes, note), [notes, note]);
  const out = useMemo(() => outgoingLinks(notes, note), [notes, note]);
  const related = useMemo(() => relatedNotes(notes, note), [notes, note]);

  async function remove() {
    if (!confirm(`Delete “${note.title || "Untitled"}”? It will be removed from all your devices.`)) return;
    await engine?.remove("note", note.id);
    router.push("/notes/");
    toast("Note deleted");
  }

  async function createFromLink(t: string) {
    const n = await engine?.create("note", noteData({ title: t, collectionId: note.collectionId }));
    if (n) router.push(`/notes/?id=${n.id}`);
  }

  return (
    <div className="flex h-full">
      <div className="scroll-thin min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border bg-background/90 px-4 py-2 backdrop-blur md:px-8">
          <Link href="/notes/" className="mr-1 p-1 text-muted md:hidden" aria-label="Back"><ArrowLeft className="size-4" /></Link>
          <Select
            value={note.collectionId ?? ""}
            onChange={(e) => void engine?.update("note", note.id, { collectionId: e.target.value || null })}
            className="h-7 w-auto border-transparent bg-transparent pl-1 text-[12.5px] text-muted hover:border-border"
            aria-label="Collection"
          >
            <option value="">No collection</option>
            {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <div className="ml-auto flex items-center gap-1">
            {note.fileId && (
              <Button size="sm" variant="ghost" onClick={async () => void openExternal(await api.files.signedUrl(note.fileId!))}>
                <Paperclip /> Original
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => router.push(`/assistant/?note=${note.id}`)} title="Ask the assistant about this note">
              <MessageSquare /> Ask
            </Button>
            <Button size="icon" variant="ghost" onClick={() => setPreview((p) => !p)} title={preview ? "Edit" : "Preview"}>
              {preview ? <PenLine /> : <Eye />}
            </Button>
            <Button size="icon" variant="ghost" onClick={() => void engine?.update("note", note.id, { pinned: !note.pinned })} title={note.pinned ? "Unpin" : "Pin"}>
              <Pin className={note.pinned ? "fill-accent text-accent" : ""} />
            </Button>
            <Button size="icon" variant="danger" onClick={() => void remove()} title="Delete"><Trash2 /></Button>
          </div>
        </div>
        <div className="mx-auto max-w-[720px] px-6 py-8 md:px-10">
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              save({ title: e.target.value });
            }}
            placeholder="Untitled"
            className="w-full bg-transparent text-[28px] font-semibold tracking-tight placeholder:text-subtle focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-subtle">
            <span>Edited {timeAgo(note.updatedAt)}</span>
            {note.kind !== "note" && <Badge>{note.kind}</Badge>}
            {allTags(note).map((t) => <Badge key={t} tone="accent">#{t}</Badge>)}
          </div>
          <div className="mt-6">
            {preview ? (
              <div onDoubleClick={() => setPreview(false)} className="min-h-[50vh] cursor-text">
                {body.trim() ? (
                  <Markdown resolveLink={(t) => byTitle.get(normalizeTitle(t)) ?? null}>{body}</Markdown>
                ) : (
                  <p className="text-[14px] text-subtle">Empty. Double-click or press the pencil to write.</p>
                )}
              </div>
            ) : (
              <textarea
                autoFocus={!body}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  save({ body: e.target.value });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setPreview(true);
                }}
                placeholder={"Write in Markdown.\n\nLink notes with [[Title]] · tag with #tag · Esc to preview"}
                className="min-h-[60vh] w-full resize-none bg-transparent font-sans text-[15px] leading-[1.7] placeholder:text-subtle focus:outline-none"
              />
            )}
          </div>
        </div>
      </div>

      {/* Connections */}
      <aside className="scroll-thin hidden w-[260px] shrink-0 overflow-y-auto border-l border-border px-4 py-6 lg:block">
        <Connections title="Backlinks" empty="No notes link here yet. Mention this note as [[Title]] elsewhere.">
          {back.map((n) => <NoteLink key={n.id} note={n} />)}
        </Connections>
        <Connections title="Links" empty="Link to other notes with [[Title]].">
          {out.resolved.map((n) => <NoteLink key={n.id} note={n} />)}
          {out.unresolved.map((t) => (
            <button key={t} onClick={() => void createFromLink(t)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-muted hover:bg-surface">
              <Plus className="size-3.5" /> Create “{t}”
            </button>
          ))}
        </Connections>
        <Connections title="Related" empty="Related notes appear as your knowledge grows.">
          {related.map((r) => <NoteLink key={r.note.id} note={r.note} hint={r.reason} />)}
        </Connections>
      </aside>
    </div>
  );
}

function Connections({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const has = Array.isArray(children) ? children.flat().filter(Boolean).length > 0 : !!children;
  return (
    <div className="mb-7">
      <p className="mb-2 flex items-center gap-1.5 px-2 text-[11.5px] font-medium text-subtle"><Link2 className="size-3" /> {title}</p>
      {has ? children : <p className="px-2 text-[12px] leading-relaxed text-subtle">{empty}</p>}
    </div>
  );
}

function NoteLink({ note, hint }: { note: Note; hint?: string }) {
  return (
    <Link href={`/notes/?id=${note.id}`} className="block rounded-md px-2 py-1.5 hover:bg-surface">
      <span className="block truncate text-[13px]">{note.title || "Untitled"}</span>
      {hint && <span className="text-[11px] text-subtle">{hint}</span>}
    </Link>
  );
}

function NewCollectionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { engine } = useScout();
  const [name, setName] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New collection">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await engine?.create("collection", collectionData({ name: name.trim() }));
          setName("");
          onOpenChange(false);
        }}
      >
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Research, Recipes, Clients" />
        <div className="mt-4 flex justify-end"><Button type="submit" variant="primary" disabled={!name.trim()}>Create</Button></div>
      </form>
    </Dialog>
  );
}
