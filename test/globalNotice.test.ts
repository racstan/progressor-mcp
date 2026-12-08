import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addGlobalRule, globalFileFor, setGlobalContext, updateGlobalRule } from "../src/globalRules.js";
import { noticeFileFor, queueGlobalNotice, takeGlobalNotice } from "../src/globalNotice.js";
import { runHook } from "../src/hooks.js";
import { Project } from "../src/project.js";
import { defaultServersDir } from "../src/servers.js";
import { tempDir } from "./tmp.js";

const NOW = new Date("2026-12-08T10:00:00.000Z");
let registry: string;
let file: string;
let servers: string;
const alive = new Set<number>();
const isAlive = (pid: number) => alive.has(pid);

/** A heartbeat record as a running server writes it (servers.ts). */
function record(pid: number, root: string, kind: "session" | "dashboard" = "session", beatAt = NOW) {
  mkdirSync(servers, { recursive: true });
  alive.add(pid);
  writeFileSync(
    join(servers, `${pid}.json`),
    JSON.stringify({ pid, kind, root, ...(kind === "session" ? { session: `s-${pid}` } : {}), version: "9.9.9", startedAt: NOW.toISOString(), beatAt: beatAt.toISOString() }),
  );
}

beforeEach(() => {
  registry = join(tempDir("progressor-notice-"), "projects.json");
  file = globalFileFor(registry);
  servers = defaultServersDir(registry);
  alive.clear();
});

describe("the notice when a rule for everything changes", () => {
  it("lives beside global.json", () => {
    expect(noticeFileFor(file)).toBe(join(registry, "..", "global-notices.json"));
  });

  it("goes only to projects with a live AI chat, once each", () => {
    record(101, "/work/a");
    record(102, "/work/a"); // a second chat in the same project: still one notice
    record(103, "/work/b");
    record(104, "/work/c");
    alive.delete(104); // its process has died
    record(105, "/work/d", "dashboard"); // not an AI chat
    record(106, "/work/e", "session", new Date(NOW.getTime() - 10 * 60_000)); // gone quiet
    const told = queueGlobalNotice(file, 'added g4 "Use pnpm"', { isAlive, now: () => NOW });
    expect(told.sort()).toEqual(["/work/a", "/work/b"]);
    const line = takeGlobalNotice(file, "/work/a");
    expect(line).toContain('added g4 "Use pnpm"');
    expect(line).toMatch(/get_status/);
    expect(takeGlobalNotice(file, "/work/a")).toBeUndefined();
    expect(takeGlobalNotice(file, "/work/b")).toContain("added g4");
    for (const root of ["/work/c", "/work/d", "/work/e", "/work/f"]) expect(takeGlobalNotice(file, root)).toBeUndefined();
  });

  it("gathers several changes made before the chat looks into one line", () => {
    record(101, "/work/a");
    queueGlobalNotice(file, 'added g4 "Use pnpm"', { isAlive, now: () => NOW });
    queueGlobalNotice(file, "removed g2", { isAlive, now: () => NOW });
    const line = takeGlobalNotice(file, "/work/a")!;
    expect(line.split("\n")).toHaveLength(1);
    expect(line).toContain('added g4 "Use pnpm"; removed g2');
    expect(takeGlobalNotice(file, "/work/a")).toBeUndefined();
  });

  it("names the last few changes when many pile up", () => {
    record(101, "/work/a");
    for (let i = 1; i <= 8; i++) queueGlobalNotice(file, `removed g${i}`, { isAlive, now: () => NOW });
    const line = takeGlobalNotice(file, "/work/a")!;
    expect(line).toContain("removed g8");
    expect(line).not.toContain("removed g1;");
    expect(line).toContain("3 earlier changes");
  });

  it("is a no-op with no chats running", () => {
    expect(queueGlobalNotice(file, "removed g2", { isAlive, now: () => NOW })).toEqual([]);
    expect(takeGlobalNotice(file, "/work/a")).toBeUndefined();
  });

  it("is sent by every change to the rules or context for everything", () => {
    // The server records the running process (alive) with a fresh heartbeat.
    const root = tempDir("progressor-live-");
    mkdirSync(servers, { recursive: true });
    const beat = new Date().toISOString();
    writeFileSync(
      join(servers, `${process.pid}.json`),
      JSON.stringify({ pid: process.pid, kind: "session", root, session: "s-x", version: "9.9.9", startedAt: beat, beatAt: beat }),
    );
    addGlobalRule(file, "Use pnpm", true);
    expect(takeGlobalNotice(file, root)).toContain('added HARD RULE g1 "Use pnpm"');
    updateGlobalRule(file, "g1", { text: "Use npm" });
    expect(takeGlobalNotice(file, root)).toContain('changed g1 to "Use npm"');
    updateGlobalRule(file, "g1", { hard: false });
    expect(takeGlobalNotice(file, root)).toContain("made g1 a preference");
    updateGlobalRule(file, "g1", { text: "" });
    expect(takeGlobalNotice(file, root)).toContain("removed g1");
    setGlobalContext(file, "computer", "Windows 11");
    expect(takeGlobalNotice(file, root)).toContain('changed "About this computer"');
    setGlobalContext(file, "me", "");
    expect(takeGlobalNotice(file, root)).toContain('cleared "About me and how I work"');
  });
});

describe("the prompt hook carries it", () => {
  it("on the next message only, and not at session start", () => {
    const root = tempDir("progressor-");
    const p = new Project({ root, session: { id: "s-a", pid: 100 }, isAlive: () => true, now: () => NOW });
    p.addGoal("Ship it", [{ title: "Do it" }]);
    record(101, root);
    queueGlobalNotice(file, 'added g4 "Use pnpm"', { isAlive, now: () => NOW });
    const run = (event: string) =>
      runHook({
        event,
        input: JSON.stringify({ session_id: "abc", cwd: root }),
        env: { PROGRESSOR_REGISTRY: registry },
        isAlive: () => true,
        canRun: () => true,
        now: () => NOW,
      });
    // A chat that is just starting reads the rules in full; the notice waits for the running chat's next message.
    expect(run("session-start")).not.toContain("added g4");
    expect(run("prompt")).toContain('[Progressor] The rules for everything changed: added g4 "Use pnpm"');
    expect(run("prompt")).not.toContain("added g4");
  });
});
