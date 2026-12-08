"use client";
import { toast } from "sonner";
import type { ApiClient } from "@scout/api-client";
import type { SyncEngine } from "@scout/sync-engine";

/** Uploads files to the server (text extraction happens there) and pulls the resulting notes. */
export async function uploadFiles(api: ApiClient, engine: SyncEngine | null, files: File[], opts: { collectionId?: string | null } = {}) {
  const created: string[] = [];
  for (const file of files) {
    const id = toast.loading(`Uploading ${file.name}…`);
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      if (opts.collectionId) form.append("collectionId", opts.collectionId);
      const res = await api.files.upload(form);
      if (res.note) created.push(res.note.id);
      toast.success(res.note ? `Added “${res.note.title}”` : `Uploaded ${file.name}`, { id, description: res.warnings?.join(" ") });
    } catch (e) {
      toast.error(`Couldn't upload ${file.name}`, { id, description: (e as Error).message });
    }
  }
  await engine?.sync();
  return created;
}

/** Records microphone audio in the browser; resolves with a Blob when stopped. */
export async function startRecording(): Promise<{ stop: () => Promise<Blob>; cancel: () => void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  const end = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        rec.onstop = () => {
          end();
          resolve(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
        };
        rec.stop();
      }),
    cancel: () => {
      rec.onstop = end;
      rec.stop();
    },
  };
}
