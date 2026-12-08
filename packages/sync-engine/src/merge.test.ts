import { describe, expect, it } from "vitest";
import { merge3 } from "./merge";

describe("merge3", () => {
  const base = { title: "A", body: "x", tags: ["a", "b"], pinned: false };
  it("takes each side's independent changes", () => {
    const r = merge3(base, { ...base, title: "A2" }, { ...base, pinned: true });
    expect(r).toEqual({ merged: { ...base, title: "A2", pinned: true }, conflicts: [] });
  });
  it("flags the same field changed differently", () => {
    const r = merge3(base, { ...base, body: "mine" }, { ...base, body: "theirs" });
    expect(r.conflicts).toEqual(["body"]);
    expect(r.merged.body).toBe("theirs");
  });
  it("set-merges tags", () => {
    const r = merge3(base, { ...base, tags: ["a", "b", "c"] }, { ...base, tags: ["b", "d"] });
    expect(r.merged.tags.sort()).toEqual(["b", "c", "d"]);
    expect(r.conflicts).toEqual([]);
  });
});
