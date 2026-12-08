"use client";
import { Lightbulb, ListTodo, Mic, NotebookPen, Paperclip, Square } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { extractTags, fromLocalInput, noteData, splitTitle, taskData } from "@scout/core";
import type { Project } from "@scout/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Kbd } from "@/components/ui/misc";
import { startRecording, uploadFiles } from "@/lib/actions";
import { useRecords, useScout } from "@/lib/scout";
import { cn } from "@/lib/utils";

type Mode = "note" | "idea" | "task";

export function QuickCapture({ open, onOpenChange, initialMode = "note" }: { open: boolean; onOpenChange: (o: boolean) => void; initialMode?: Mode }) {
  const { engine, api, health } = useScout();
  const router = useRouter();
  const { items: projects } = useRecords("project");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [projectId, setProjectId] = useState("");
  const [recording, setRecording] = useState<null | { stop: () => Promise<Blob>; cancel: () => void }>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setText("");
      setDue("");
    } else recording?.cancel();
  }, [open, initialMode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(openAfter = false) {
    if (!engine || !text.trim()) return;
    if (mode === "task") {
      const [first, ...rest] = text.trim().split("\n");
      await engine.create("task", taskData({ title: first!.slice(0, 500), details: rest.join("\n"), dueAt: fromLocalInput(due), projectId: projectId || null }));
      toast.success("Task added");
    } else {
      const { title, body } = splitTitle(text);
      const n = await engine.create("note", noteData({ title, body, kind: mode, tags: extractTags(text) }));
      toast.success(mode === "idea" ? "Idea captured" : "Note saved");
      if (openAfter) router.push(`/notes/?id=${n.id}`);
    }
    onOpenChange(false);
  }

  async function toggleVoice() {
    if (recording) {
      setBusy(true);
      const blob = await recording.stop();
      setRecording(null);
      try {
        if (health?.transcription) {
          const form = new FormData();
          form.append("file", blob, "voice.webm");
          const { text: t } = await api.ai.transcribe(form);
          setText((prev) => (prev ? `${prev}\n${t}` : t));
        } else {
          await uploadFiles(api, engine, [new File([blob], `Voice note ${new Date().toLocaleString()}.webm`, { type: blob.type })]);
          onOpenChange(false);
        }
      } catch (e) {
        toast.error("Transcription failed", { description: (e as Error).message });
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      setRecording(await startRecording());
    } catch {
      toast.error("Microphone unavailable", { description: "Allow microphone access in your browser to record voice notes." });
    }
  }

  const tabs: Array<{ id: Mode; label: string; icon: React.ReactNode }> = [
    { id: "note", label: "Note", icon: <NotebookPen /> },
    { id: "idea", label: "Idea", icon: <Lightbulb /> },
    { id: "task", label: "Task", icon: <ListTodo /> },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Quick capture">
      <div className="mb-3 flex gap-1 rounded-md bg-background p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setMode(t.id)}
            className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-[7px] py-1.5 text-[13px] font-medium [&_svg]:size-3.5", mode === t.id ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      <Textarea
        autoFocus
        rows={mode === "task" ? 3 : 7}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save(e.shiftKey);
        }}
        placeholder={mode === "task" ? "What needs doing? (first line is the title)" : mode === "idea" ? "Capture the idea before it's gone…" : "Write in Markdown. Link notes with [[Title]], tag with #tag"}
      />
      {mode === "task" && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
            <option value="">No project</option>
            {(projects as Project[]).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => void toggleVoice()} disabled={busy} title={health?.transcription ? "Dictate" : "Record a voice note"} className={recording ? "text-danger" : ""}>
            {recording ? <Square /> : <Mic />}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => fileRef.current?.click()} title="Attach PDF, image or audio">
            <Paperclip />
          </Button>
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept=".pdf,image/*,audio/*,.txt,.md"
            onChange={async (e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) {
                onOpenChange(false);
                await uploadFiles(api, engine, files);
              }
            }}
          />
          {recording && <span className="ml-1 text-[12px] text-danger">Recording… click ■ to stop</span>}
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-subtle sm:inline"><Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd></span>
          <Button variant="primary" onClick={() => void save()} disabled={!text.trim() || busy}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
