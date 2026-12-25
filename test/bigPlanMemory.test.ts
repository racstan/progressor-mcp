// A big plan must not stay in memory once per chat (memory rule s11): the archive of finished goals was kept
// whole, twice, by every Project, and a kept title kept its whole file.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getHeapStatistics } from "node:v8";
import { describe, expect, it } from "vitest";
import { formatArchive, parseArchive } from "../src/archive.js";
import { collectGarbage } from "../src/gcTrim.js";
import { ownText, ownTexts } from "../src/ownText.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const MB = 1024 * 1024;
const heap = () => {
  collectGarbage();
  collectGarbage();
  return getHeapStatistics().used_heap_size;
};

describe("ownTexts", () => {
  it("gives the same values, leaving what is not a list or a plain object", () => {
    const set = new Set(["a"]);
    const value = { title: "A long enough title › é 🙂", list: ["another long enough text", 3, null, undefined], set, none: undefined };
    expect(ownTexts(value)).toEqual(value);
    expect(ownTexts(value).set).toBe(set);
    expect(ownText("lone \ud800 surrogate text")).toBe("lone \ud800 surrogate text");
  });

  it("lets go of the file a title was cut from", () => {
    const before = heap();
    const titles = Array.from({ length: 20 }, (_, i) => ownText(`${i} ${"x".repeat(MB)}`.replace(/^/, "").slice(0, 40)));
    expect(heap() - before).toBeLessThan(5 * MB);
    expect(titles).toHaveLength(20);
  });
});

describe("the archive of finished goals", () => {
  const goals = Array.from({ length: 40 }, (_, i) => ({ id: `goal-number-${i}`, archivedAt: "2026-10-01T10:00:00.000Z", text: `# Goal ${i} ›\n\n## Tasks\n\n- [x] Task of ${i} ^t1\n\n${"note ".repeat(5000)}\n` }));

  it("is not kept by every Project that looked in it", () => {
    const root = tempDir("progressor-archive-memory-");
    mkdirSync(join(root, ".progressor", "archive"), { recursive: true });
    const text = formatArchive(2026, goals);
    writeFileSync(join(root, ".progressor", "archive", "2026.md"), text);
    const make = () => new Project({ root, session: { id: "s-a", pid: process.pid } });
    const look = (p: Project) => {
      expect(p.archivedGoals()).toHaveLength(40);
      expect(p.plan("goal-number-39").tasks[0]!.title).toBe("Task of 39");
      return p;
    };
    const first = look(make());
    const before = heap();
    const chats = Array.from({ length: 6 }, () => look(make()));
    // the file is about 1 MB of text, 2 MB in memory: six more chats kept 24 MB
    expect(heap() - before).toBeLessThan(3 * MB);
    expect([first, ...chats]).toHaveLength(7);
  });
});

describe("indexArchive", () => {
  it("gives each goal's text exactly as it was, whatever its line ends and blank lines", () => {
    const texts = ["# A\n\n## Tasks\n", "# B\r\n\r\nwindows\r\n", "", "# C\n\n\n", "# D <!-- archived goal: not a marker -->\n"];
    const goals = texts.map((text, i) => ({ id: `g${i}`, archivedAt: "2026-10-01T10:00:00.000Z", text }));
    const read = parseArchive(formatArchive(2026, goals));
    expect(read.map((g) => g.id)).toEqual(["g0", "g1", "g2", "g3", "g4"]);
    expect(read.filter((_, i) => i !== 2).map((g) => g.text)).toEqual(texts.filter((_, i) => i !== 2));
    expect(read[2]!.text.trim()).toBe("");
  });
});
