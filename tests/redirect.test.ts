import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/src/lib/redirect";

const ORIGIN = "https://zimz.example";

describe("safeNextPath", () => {
  it("keeps same-origin paths including query and hash", () => {
    expect(safeNextPath("/tasks?view=grid#top", ORIGIN)).toBe("/tasks?view=grid#top");
  });

  it("falls back to / when there is no target", () => {
    expect(safeNextPath(null, ORIGIN)).toBe("/");
    expect(safeNextPath("", ORIGIN)).toBe("/");
  });

  it("rejects targets that browsers resolve to another origin", () => {
    // The last three start with a single "/" and passed the old prefix check.
    for (const next of [
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "/\\/evil.example",
      "/\t/evil.example",
      "javascript:alert(1)",
    ]) {
      expect(safeNextPath(next, ORIGIN), JSON.stringify(next)).toBe("/");
    }
  });
});
