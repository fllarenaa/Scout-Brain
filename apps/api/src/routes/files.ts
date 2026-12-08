import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { transcribe, transcriptionAvailable } from "@scout/ai-engine";
import { noteData } from "@scout/core";
import type { FileRecord, Note, NoteKind } from "@scout/types";
import type { AppContext } from "../context";
import { extractPdfText, isAudio, isImage, isPdf, isText, ocrImage } from "../services/extract";

interface FileRow {
  id: string;
  user_id: string;
  filename: string;
  mime_type: string;
  size: number;
  storage_key: string;
  extracted_text: string | null;
  note_id: string | null;
  created_at: Date | string;
}
const toFile = (r: FileRow): FileRecord => ({
  id: r.id,
  filename: r.filename,
  mimeType: r.mime_type,
  size: Number(r.size),
  extractedText: r.extracted_text,
  noteId: r.note_id,
  createdAt: (r.created_at instanceof Date ? r.created_at : new Date(r.created_at)).toISOString(),
});

const MAX_BYTES = 50 * 1024 * 1024;
const safeName = (n: string) => n.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 180) || "file";

export async function fileRoutes(app: FastifyInstance, ctx: AppContext) {
  /**
   * Upload a PDF, photo, audio or text file. Text is extracted (PDF text layer, OCR for images,
   * transcription for audio) and, unless createNote=false, a note is created that syncs to every device.
   */
  app.post("/files", { preHandler: app.authenticate }, async (req, reply) => {
    const part = await req.file({ limits: { fileSize: MAX_BYTES } });
    if (!part) return reply.code(400).send({ error: "Send a file in the 'file' field." });
    const buf = await part.toBuffer();
    if (part.file.truncated) return reply.code(413).send({ error: "File is larger than 50 MB." });
    const field = (k: string) => (part.fields[k] as { value?: string } | undefined)?.value;
    const createNote = field("createNote") !== "false";
    const title = field("title");
    const collectionId = field("collectionId") || null;
    const id = randomUUID();
    const name = safeName(part.filename);
    const dir = join(ctx.config.uploadDir, req.userId);
    await mkdir(dir, { recursive: true });
    const key = `${req.userId}/${id}`;
    await writeFile(join(ctx.config.uploadDir, key), buf);

    let text: string | null = null;
    let kind: NoteKind = "document";
    const warnings: string[] = [];
    try {
      if (isPdf(part.mimetype, name)) text = await extractPdfText(buf);
      else if (isImage(part.mimetype)) {
        if (ctx.config.ocr.enabled) text = await ocrImage(buf, ctx.config.ocr.langs, ctx.config.dataDir);
        else warnings.push("OCR is disabled on this server.");
      } else if (isAudio(part.mimetype, name)) {
        kind = "voice";
        if (transcriptionAvailable(ctx.config.transcription))
          text = (await transcribe(ctx.config.transcription, { bytes: buf, filename: name, mimeType: part.mimetype, language: field("language") })).text;
        else warnings.push("Voice note saved. Transcription isn't configured on the server, so there's no text yet.");
      } else if (isText(part.mimetype, name)) text = buf.toString("utf8");
    } catch (err) {
      req.log.warn({ err }, "text extraction failed");
      warnings.push(`Couldn't extract text: ${(err as Error).message}`);
    }
    if (text !== null && !text.trim() && isPdf(part.mimetype, name)) warnings.push("This PDF has no text layer (scanned). Take a photo of the pages to OCR them instead.");

    let note: Note | null = null;
    if (createNote) {
      const noteId = randomUUID();
      const display = title?.trim() || name.replace(/\.[^.]+$/, "");
      const body = text?.trim() ? text.trim() : kind === "voice" ? "_Voice note — no transcript._" : `_Attached file: ${name}_`;
      note = (await ctx.sync.createRecord(req.userId, "note", noteId, {
        ...noteData({ title: display, body, kind, collectionId, fileId: id }),
      })) as Note;
    }
    const { rows } = await ctx.db.query<FileRow>(
      `INSERT INTO files(id, user_id, filename, mime_type, size, storage_key, sha256, extracted_text, note_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [id, req.userId, name, part.mimetype, buf.length, key, createHash("sha256").update(buf).digest("hex"), text, note?.id ?? null],
    );
    return reply.code(201).send({ file: toFile(rows[0]!), note, warnings });
  });

  app.get("/files", { preHandler: app.authenticate }, async (req) => {
    const { rows } = await ctx.db.query<FileRow>("SELECT * FROM files WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500", [req.userId]);
    return { files: rows.map(toFile) };
  });

  app.get<{ Params: { id: string } }>("/files/:id", { preHandler: app.authenticate }, async (req, reply) => {
    const { rows } = await ctx.db.query<FileRow>("SELECT * FROM files WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    if (!rows[0]) return reply.code(404).send({ error: "File not found" });
    return { file: toFile(rows[0]) };
  });

  app.post<{ Params: { id: string } }>("/files/:id/link", { preHandler: app.authenticate }, async (req, reply) => {
    const { rows } = await ctx.db.query("SELECT 1 FROM files WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    if (!rows[0]) return reply.code(404).send({ error: "File not found" });
    const token = await ctx.auth.fileToken(req.userId, req.params.id);
    return { url: `/files/${req.params.id}/raw?token=${encodeURIComponent(token)}` };
  });

  app.get<{ Params: { id: string }; Querystring: { token?: string } }>("/files/:id/raw", async (req, reply) => {
    const userId = req.query.token ? await ctx.auth.verifyFileToken(req.query.token, req.params.id) : null;
    if (!userId) return reply.code(401).send({ error: "Link expired" });
    const { rows } = await ctx.db.query<FileRow>("SELECT * FROM files WHERE id = $1 AND user_id = $2", [req.params.id, userId]);
    const f = rows[0];
    if (!f) return reply.code(404).send({ error: "File not found" });
    reply.header("content-type", f.mime_type);
    reply.header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(f.filename)}`);
    reply.header("cache-control", "private, max-age=600");
    return reply.send(createReadStream(join(ctx.config.uploadDir, f.storage_key)));
  });
}
