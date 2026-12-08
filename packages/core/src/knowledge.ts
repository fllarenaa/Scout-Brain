import type { Note } from "@scout/types";
import { extractTags, extractWikiLinks, normalizeTitle, tokenize } from "./text";

/** Notes whose body links to `note` with [[note.title]]. */
export function backlinks(notes: readonly Note[], note: Note): Note[] {
  const target = normalizeTitle(note.title);
  if (!target) return [];
  return notes.filter(
    (n) => !n.deleted && n.id !== note.id && extractWikiLinks(n.body).some((l) => normalizeTitle(l) === target),
  );
}

/** Notes this note links to (resolved by title). Unresolved links are returned separately. */
export function outgoingLinks(notes: readonly Note[], note: Note): { resolved: Note[]; unresolved: string[] } {
  const byTitle = new Map<string, Note>();
  for (const n of notes) if (!n.deleted) byTitle.set(normalizeTitle(n.title), n);
  const resolved: Note[] = [];
  const unresolved: string[] = [];
  for (const link of extractWikiLinks(note.body)) {
    const hit = byTitle.get(normalizeTitle(link));
    if (hit && hit.id !== note.id) resolved.push(hit);
    else if (!hit) unresolved.push(link);
  }
  return { resolved, unresolved };
}

export function allTags(note: Pick<Note, "tags" | "body" | "title">): string[] {
  return [...new Set([...note.tags.map((t) => t.toLowerCase()), ...extractTags(`${note.title}\n${note.body}`)])];
}

const STOP = new Set(
  "the and for with that this from are was were you your have has not but can will about into what when where which who how para com que uma por dos das nos nas não mais como mas sua seu está ser são foi".split(" "),
);

function termSet(note: Note): Set<string> {
  return new Set(tokenize(`${note.title} ${note.title} ${note.body}`).filter((t) => t.length > 3 && !STOP.has(t)));
}

/**
 * Related notes ranked by: direct links (either direction), shared tags, same collection,
 * then vocabulary overlap (Jaccard). Pure and deterministic so every client shows the same list.
 */
export function relatedNotes(notes: readonly Note[], note: Note, limit = 5): Array<{ note: Note; score: number; reason: string }> {
  const live = notes.filter((n) => !n.deleted && n.id !== note.id);
  const linked = new Set(outgoingLinks(notes, note).resolved.map((n) => n.id));
  const linkedBack = new Set(backlinks(notes, note).map((n) => n.id));
  const tags = new Set(allTags(note));
  const terms = termSet(note);
  const scored = live.map((n) => {
    let score = 0;
    let reason = "";
    if (linked.has(n.id) || linkedBack.has(n.id)) {
      score += 5;
      reason = "Linked";
    }
    const shared = allTags(n).filter((t) => tags.has(t));
    if (shared.length) {
      score += 2 * shared.length;
      reason ||= `#${shared[0]}`;
    }
    if (note.collectionId && n.collectionId === note.collectionId) {
      score += 1;
      reason ||= "Same collection";
    }
    const other = termSet(n);
    let inter = 0;
    for (const t of terms) if (other.has(t)) inter++;
    const union = terms.size + other.size - inter;
    const jaccard = union ? inter / union : 0;
    score += jaccard * 4;
    if (!reason && jaccard > 0.05) reason = "Similar content";
    return { note: n, score, reason };
  });
  return scored.filter((s) => s.score > 0.2).sort((a, b) => b.score - a.score).slice(0, limit);
}
