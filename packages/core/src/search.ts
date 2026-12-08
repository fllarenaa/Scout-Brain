import type { Note, Project, Task } from "@scout/types";
import { excerpt, snippetAround, tokenize } from "./text";

export interface LocalSearchHit {
  entity: "note" | "task" | "project";
  id: string;
  title: string;
  snippet: string;
  score: number;
}

function score(query: string[], title: string, body: string): number {
  if (!query.length) return 0;
  const t = tokenize(title);
  const b = tokenize(body);
  let s = 0;
  let matched = 0;
  for (const q of query) {
    const inTitle = t.filter((w) => w.startsWith(q)).length;
    const inBody = b.filter((w) => w.startsWith(q)).length;
    if (inTitle || inBody) matched++;
    s += inTitle * 3 + Math.min(inBody, 10);
  }
  if (matched < query.length) return 0; // all terms must match (AND semantics)
  return s / Math.sqrt(1 + b.length / 50);
}

/** Offline, client-side search across everything stored locally. */
export function searchLocal(
  q: string,
  data: { notes: readonly Note[]; tasks: readonly Task[]; projects: readonly Project[] },
  limit = 30,
): LocalSearchHit[] {
  const terms = tokenize(q);
  const hits: LocalSearchHit[] = [];
  for (const n of data.notes) {
    if (n.deleted) continue;
    const s = score(terms, n.title, `${n.body} ${n.tags.join(" ")}`);
    if (s > 0) hits.push({ entity: "note", id: n.id, title: n.title || "Untitled", snippet: snippetAround(n.body, terms), score: s });
  }
  for (const t of data.tasks) {
    if (t.deleted) continue;
    const s = score(terms, t.title, t.details);
    if (s > 0) hits.push({ entity: "task", id: t.id, title: t.title, snippet: excerpt(t.details) || t.status, score: s * 0.9 });
  }
  for (const p of data.projects) {
    if (p.deleted) continue;
    const s = score(terms, p.name, p.description);
    if (s > 0) hits.push({ entity: "project", id: p.id, title: p.name, snippet: excerpt(p.description), score: s * 0.9 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
