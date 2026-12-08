import { excerpt, snippetAround, tokenize } from "@scout/core";
import { chunkText, type RetrievedPassage } from "@scout/ai-engine";
import type { SearchHit } from "@scout/types";
import type { Db } from "../db";

const STOP = new Set(
  ("the and for with that this from are was were you your have has not but can will about into what when where which who how why does did " +
    "para com que uma por dos das nos nas não nao mais como mas sua seu esta está ser são sao foi qual quais quando onde porque meu minha meus minhas " +
    "sobre isso esse essa tem ter fazer the of to in on is it de da do em os as um uns umas o a e")
    .split(/\s+/),
);

const FTS_DOC = `to_tsvector('simple'::regconfig,
    coalesce(data->>'title','') || ' ' || coalesce(data->>'name','') || ' ' ||
    coalesce(data->>'body','') || ' ' || coalesce(data->>'details','') || ' ' || coalesce(data->>'description',''))`;

/** Prefix-matching OR query from free text, e.g. "project deadline" → 'project:* | deadline:*'. */
export function toTsQuery(text: string, mode: "and" | "or"): string | null {
  const terms = [...new Set(tokenize(text).filter((t) => t.length > 1 && !STOP.has(t)))].slice(0, 12);
  if (!terms.length) return null;
  return terms.map((t) => `${t.replace(/[^\p{L}\p{N}]/gu, "")}:*`).filter((t) => t.length > 2).join(mode === "and" ? " & " : " | ") || null;
}

interface Row {
  id: string;
  entity: "note" | "task" | "project";
  data: Record<string, string>;
  rank: number;
}

export class RetrievalService {
  constructor(private db: Db) {}

  /** Full-text search across notes, tasks and projects (all terms must match). */
  async search(userId: string, q: string, limit: number): Promise<SearchHit[]> {
    const tsq = toTsQuery(q, "and");
    if (!tsq) return [];
    const { rows } = await this.db.query<Row>(
      `SELECT id, entity, data, ts_rank(${FTS_DOC}, to_tsquery('simple', $2)) AS rank
         FROM records
        WHERE user_id = $1 AND NOT deleted AND entity IN ('note','task','project')
          AND ${FTS_DOC} @@ to_tsquery('simple', $2)
        ORDER BY rank DESC, updated_at DESC LIMIT $3`,
      [userId, tsq, limit],
    );
    const terms = tokenize(q);
    return rows.map((r) => {
      const title = r.data.title || r.data.name || "Untitled";
      const text = r.data.body ?? r.data.details ?? r.data.description ?? "";
      return { entity: r.entity, id: r.id, title, snippet: text ? snippetAround(text, terms) : excerpt(title), score: Number(r.rank) };
    });
  }

  /**
   * Retrieval for AI answers: finds candidate notes with an OR full-text query, splits them into
   * chunks, and returns the best-matching passages across notes.
   */
  async passages(userId: string, question: string, opts: { noteId?: string | null; max?: number } = {}): Promise<RetrievedPassage[]> {
    const max = opts.max ?? 6;
    let notes: Array<{ id: string; data: Record<string, string>; rank: number }>;
    if (opts.noteId) {
      const { rows } = await this.db.query<Row>(
        "SELECT id, entity, data, 1 AS rank FROM records WHERE user_id = $1 AND id = $2 AND NOT deleted",
        [userId, opts.noteId],
      );
      notes = rows;
    } else {
      const tsq = toTsQuery(question, "or");
      if (!tsq) return [];
      const { rows } = await this.db.query<Row>(
        `SELECT id, entity, data, ts_rank(${FTS_DOC}, to_tsquery('simple', $2)) AS rank
           FROM records
          WHERE user_id = $1 AND NOT deleted AND entity = 'note' AND ${FTS_DOC} @@ to_tsquery('simple', $2)
          ORDER BY rank DESC LIMIT 12`,
        [userId, tsq],
      );
      notes = rows;
    }
    const qTerms = new Set(tokenize(question).filter((t) => !STOP.has(t)));
    const scored: RetrievedPassage[] = [];
    for (const n of notes) {
      const title = n.data.title || "Untitled";
      const chunks = chunkText(n.data.body ?? "");
      chunks.forEach((chunk, i) => {
        const words = tokenize(`${title} ${chunk}`);
        let hits = 0;
        for (const w of words) for (const t of qTerms) if (w.startsWith(t)) hits++;
        // Document-scoped chats keep the opening chunks even without keyword hits (summaries, overviews).
        const positional = opts.noteId ? Math.max(0, 3 - i) * 0.5 : 0;
        const score = (hits / Math.sqrt(words.length + 1)) * (1 + Number(n.rank)) + positional;
        if (score > 0) scored.push({ noteId: n.id, title, text: chunk, score });
      });
    }
    scored.sort((a, b) => b.score - a.score);
    // At most 2 passages per note so one long document doesn't crowd out others.
    const perNote = new Map<string, number>();
    const out: RetrievedPassage[] = [];
    for (const p of scored) {
      const c = perNote.get(p.noteId) ?? 0;
      if (!opts.noteId && c >= 2) continue;
      perNote.set(p.noteId, c + 1);
      out.push(p);
      if (out.length >= max) break;
    }
    return out;
  }
}
