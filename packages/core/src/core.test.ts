import { describe, expect, it } from "vitest";
import { backlinks, checksum, dueBucket, extractTags, extractWikiLinks, noteData, relatedNotes, searchLocal, uuid } from "./index";
import type { Note } from "@scout/types";

const note = (title: string, body: string, extra: Partial<Note> = {}): Note => ({
  ...noteData({ title, body }), id: uuid(), version: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", deleted: false, ...extra,
});

describe("core", () => {
  it("parses links and tags", () => {
    expect(extractWikiLinks("see [[Alpha]] and [[Beta|b]]")).toEqual(["Alpha", "Beta"]);
    expect(extractTags("hello #Work and #ideias-2026")).toEqual(["work", "ideias-2026"]);
  });
  it("computes backlinks and related notes", () => {
    const a = note("Alpha", "root");
    const b = note("Beta", "links to [[alpha]] #x");
    const c = note("Gamma", "unrelated #x");
    expect(backlinks([a, b, c], a).map((n) => n.id)).toEqual([b.id]);
    expect(relatedNotes([a, b, c], b).map((r) => r.note.id)).toContain(c.id);
  });
  it("checksums are key-order independent", () => {
    expect(checksum({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(checksum({ b: [1, { d: 3, c: 2 }], a: 1 }));
  });
  it("searches offline with accent-insensitive prefix matching", () => {
    const hits = searchLocal("reuniao", { notes: [note("Reunião de equipe", "pauta")], tasks: [], projects: [] });
    expect(hits).toHaveLength(1);
  });
  it("buckets due dates", () => {
    const now = new Date("2026-06-10T12:00:00");
    expect(dueBucket({ status: "todo", dueAt: "2026-06-09T12:00:00" }, now)).toBe("overdue");
    expect(dueBucket({ status: "todo", dueAt: "2026-06-10T18:00:00" }, now)).toBe("today");
    expect(dueBucket({ status: "done", dueAt: null }, now)).toBe("done");
  });
});
