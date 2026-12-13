// The safety net: the dashboard reads the project's chat logs that grew since the last count, so a chat
// with no Stop hook (one prompt, a helper, a session that was killed) is still counted.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catchUpCost, catchUpNext, logFolderFor } from "../src/costCatchUp.js";
import { totalTokens } from "../src/cost.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const reply = (id: string, input: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "assistant", timestamp: "2026-12-01T10:00:00Z", ...extra, message: { id, usage: { input_tokens: input, output_tokens: 0 }, content: [] } }) + "\n";

describe("the log folder Claude Code uses for a project", () => {
  it("is the folder path with every character that is not a letter or digit as a dash", () => {
    expect(logFolderFor(String.raw`C:\Programming\CompStack\Progressor`)).toBe("C--Programming-CompStack-Progressor");
    expect(logFolderFor("/home/me/my app")).toBe("-home-me-my-app");
  });
});

describe("catching up on logs no hook read", () => {
  function setup() {
    const root = tempDir("progressor-catch-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const logs = tempDir("progressor-catch-logs-");
    const folder = join(logs, logFolderFor(root));
    mkdirSync(folder, { recursive: true });
    return { root, p, logs, folder };
  }
  const total = (p: Project) => {
    const b = p.costBook();
    return totalTokens(b.other) + Object.values(b.goals).reduce((n, g) => n + totalTokens(g.usage) + Object.values(g.steps).reduce((m, s) => m + totalTokens(s), 0), 0);
  };

  it("counts a chat that grew, and each reply once, however often it runs", () => {
    const { p, logs, folder } = setup();
    writeFileSync(join(folder, "chat1.jsonl"), reply("m1", 10) + reply("m2", 5));
    catchUpCost(p, logs, { force: true });
    catchUpCost(p, logs, { force: true });
    expect(total(p)).toBe(15);
    writeFileSync(join(folder, "chat1.jsonl"), reply("m1", 10) + reply("m2", 5) + reply("m3", 1));
    catchUpCost(p, logs, { force: true });
    expect(total(p)).toBe(16);
  });

  it("counts the chats of the project's worktrees too, and no other project's", () => {
    const { p, root, logs, folder } = setup();
    const wt = join(logs, `${logFolderFor(root)}--claude-worktrees-quick-fox`);
    const other = join(logs, `${logFolderFor(root)}-private`);
    mkdirSync(wt);
    mkdirSync(other);
    writeFileSync(join(folder, "a.jsonl"), reply("m1", 1));
    writeFileSync(join(wt, "b.jsonl"), reply("m2", 2));
    writeFileSync(join(other, "c.jsonl"), reply("m3", 4));
    catchUpCost(p, logs, { force: true });
    expect(total(p)).toBe(3);
  });

  it("reads sub-agent logs, and does nothing without a log folder", () => {
    const { p, logs, folder } = setup();
    mkdirSync(join(folder, "chat1", "subagents"), { recursive: true });
    writeFileSync(join(folder, "chat1.jsonl"), reply("m1", 1));
    writeFileSync(join(folder, "chat1", "subagents", "agent-1.jsonl"), reply("s1", 2));
    catchUpCost(p, logs, { force: true });
    expect(total(p)).toBe(3);
    expect(() => catchUpCost(p, join(logs, "nowhere"), { force: true })).not.toThrow();
  });

  it("reads at most a budget of new bytes in one go, and the rest the next time", () => {
    const { p, logs, folder } = setup();
    for (let i = 0; i < 4; i++) writeFileSync(join(folder, `c${i}.jsonl`), reply(`m${i}`, 1));
    catchUpCost(p, logs, { force: true, budgetBytes: 1 });
    expect(total(p)).toBe(1); // one chat, then the budget was spent
    catchUpCost(p, logs, { force: true, budgetBytes: 1 });
    catchUpCost(p, logs, { force: true, budgetBytes: 1_000_000 });
    expect(total(p)).toBe(4);
  });

  it("is not repeated within a short time unless forced", () => {
    const { p, logs, folder } = setup();
    writeFileSync(join(folder, "a.jsonl"), reply("m1", 1));
    catchUpCost(p, logs, { force: true });
    writeFileSync(join(folder, "b.jsonl"), reply("m2", 1));
    catchUpCost(p, logs);
    expect(total(p)).toBe(1);
    catchUpCost(p, logs, { force: true });
    expect(total(p)).toBe(2);
  });
});

describe("counting on the dashboard's timer, one project per tick", () => {
  it("books a different project each time, within a small byte budget, with no page open", () => {
    const logs = tempDir("progressor-tick-logs-");
    const make = () => {
      const root = tempDir("progressor-tick-");
      const p = new Project({ root, session: { id: "s", pid: process.pid } });
      p.addGoal("Login", [{ title: "Route" }]);
      mkdirSync(join(logs, logFolderFor(root)), { recursive: true });
      writeFileSync(join(logs, logFolderFor(root), "chat.jsonl"), reply("m1", 7));
      return p;
    };
    const a = make();
    const b = make();
    const tokens = (p: Project) => p.costBook().other.input;
    catchUpNext([a, b], logs, { force: true });
    expect([tokens(a), tokens(b)].filter((n) => n > 0)).toHaveLength(1);
    catchUpNext([a, b], logs, { force: true });
    expect([tokens(a), tokens(b)]).toEqual([7, 7]);
    // nothing to count: no projects is fine
    expect(() => catchUpNext([], logs)).not.toThrow();
  });
});
