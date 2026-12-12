// The plan text store (project.ts): one copy of each file for the whole process, and only so much of it
// (memory rule s11), so the dashboard and every chat in the shared process don't each keep the plans.
import { utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXT_KEEP_CHARS, keptTextChars, readKept } from "../src/project.js";
import { tempDir } from "./tmp.js";

describe("the plan text store", () => {
  it("gives a file's new text once it changed, and nothing once it is gone", () => {
    const file = join(tempDir("progressor-kept-"), "a.md");
    writeFileSync(file, "one");
    expect(readKept(file)).toBe("one");
    writeFileSync(file, "two!");
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(readKept(file)).toBe("two!");
    writeFileSync(file, "");
    expect(readKept(join(file, "..", "missing.md"))).toBeUndefined();
  });

  it("keeps no more than its share, dropping the files used longest ago", () => {
    const dir = tempDir("progressor-kept-");
    const big = "x".repeat(Math.ceil(TEXT_KEEP_CHARS / 3));
    const files = [0, 1, 2, 3, 4].map((i) => join(dir, `${i}.md`));
    for (const f of files) {
      writeFileSync(f, big);
      readKept(f);
    }
    expect(keptTextChars()).toBeLessThanOrEqual(TEXT_KEEP_CHARS);
    // the newest is still kept and still right
    expect(readKept(files[4]!)).toBe(big);
  });
});

describe("what the shared process keeps (memory rule s11)", () => {
  it("keeps about a million characters of plan text: the projects in use, not every project's", () => {
    // Measured 2026-12-12 with 25 projects: the old 4 million kept every plan, 4 to 8 MB of the 50 MB budget.
    expect(TEXT_KEEP_CHARS).toBeLessThanOrEqual(1_000_000);
  });
});
