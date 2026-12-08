const WIKI_LINK = /\[\[([^\[\]\n|]{1,200})(?:\|[^\[\]\n]*)?\]\]/g;
const TAG = /(?:^|\s)#([\p{L}\p{N}_-]{1,64})/gu;

/** Titles referenced with [[Title]] or [[Title|alias]]. */
export function extractWikiLinks(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(WIKI_LINK)) out.add(m[1]!.trim());
  return [...out];
}

/** Hashtags in text, lower-cased, without '#'. */
export function extractTags(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TAG)) out.add(m[1]!.toLowerCase());
  return [...out];
}

export function normalizeTitle(title: string): string {
  return title.trim().toLocaleLowerCase();
}

/** First non-empty line of a body, stripped of markdown heading marks. */
export function deriveTitle(body: string, fallback = "Untitled"): string {
  const line = body.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean);
  if (!line) return fallback;
  return line.length > 80 ? `${line.slice(0, 77)}…` : line;
}

/** Plain-text excerpt suitable for list rows. */
export function excerpt(body: string, max = 160): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t: string, a?: string) => a ?? t)
    .replace(/[#>*_`~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

/** Lower-case word tokens (unicode-aware), dropping very short words. */
export function tokenize(text: string): string[] {
  return (text.toLocaleLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").match(/[\p{L}\p{N}]{2,}/gu) ?? []);
}

export function snippetAround(text: string, terms: string[], radius = 80): string {
  const flat = text.replace(/\s+/g, " ");
  const lower = flat.toLocaleLowerCase();
  let pos = -1;
  for (const t of terms) {
    pos = lower.indexOf(t);
    if (pos >= 0) break;
  }
  if (pos < 0) return excerpt(flat, radius * 2);
  const start = Math.max(0, pos - radius);
  const end = Math.min(flat.length, pos + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

/**
 * Splits captured text into title + body. A leading Markdown heading becomes the title and is
 * removed from the body; otherwise the first line is used as the title and the body is kept whole.
 */
export function splitTitle(text: string): { title: string; body: string } {
  const trimmed = text.trim();
  const m = trimmed.match(/^#{1,6}\s+(.+)\n?([\s\S]*)$/);
  if (m) return { title: m[1]!.trim().slice(0, 200), body: m[2]!.trim() };
  return { title: deriveTitle(trimmed), body: trimmed };
}
