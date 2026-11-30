// Time worked that is true: only time when work was going on, with overlapping steps counted once,
// and no clock running while a step waits on someone (stats.ts activeMinutes, planFile.ts TIMED).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addActivity, collectTranscript, emptyBook, pastActivity, readBook, writeBook } from "../src/cost.js";
import { TIMED } from "../src/planFile.js";
import { type StatsGoal, type StatsTask, activeMinutes, projectStats, stepStretch } from "../src/stats.js";
import { tempDir } from "./tmp.js";

const T0 = Date.parse("2026-11-01T09:00:00.000Z");
const min = (m: number) => T0 + m * 60_000;
const iso = (m: number) => new Date(min(m)).toISOString();
/** Activity every 5 minutes from a to b (minutes after T0). */
const every5 = (a: number, b: number) => Array.from({ length: Math.floor((b - a) / 5) + 1 }, (_, i) => min(a + i * 5));

describe("active minutes", () => {
  it("counts a stretch with steady activity in full", () => {
    expect(activeMinutes([[min(0), min(60)]], every5(0, 60))).toBe(60);
  });

  it("leaves out a gap longer than 20 minutes with nothing going on, such as a night", () => {
    // work 0-60, nothing until 600, work 600-660: two hours, not eleven
    expect(activeMinutes([[min(0), min(660)]], [...every5(0, 55), ...every5(600, 655)])).toBe(120);
  });

  it("keeps a short pause of 20 minutes or less", () => {
    expect(activeMinutes([[min(0), min(60)]], [min(0), min(20), min(40), min(60)])).toBe(60);
  });

  it("counts overlapping steps once", () => {
    expect(activeMinutes([[min(0), min(60)], [min(30), min(90)]], every5(0, 90))).toBe(90);
  });

  it("counts nothing outside the steps", () => {
    expect(activeMinutes([[min(30), min(60)]], every5(0, 120))).toBe(30);
  });
});

describe("a step's stretch", () => {
  const now = new Date(min(1000));
  const t = (status: StatsTask["status"], extra: Partial<StatsTask> = {}): StatsTask => ({ id: "t1", title: "T", status, spent: 0, startedAt: iso(0), ...extra });

  it("runs from its start to when it finished", () => {
    expect(stepStretch(t("done", { finishedAt: iso(50) }), now)).toEqual([min(0), min(50)]);
  });

  it("runs up to now while it is being worked on", () => {
    expect(stepStretch(t("in progress", { timingSince: iso(0) }), now)).toEqual([min(0), now.getTime()]);
  });

  it("stops when it was handed to someone to wait on", () => {
    expect(stepStretch(t("waiting on you", { timingSince: iso(0), updated: { at: iso(40) } }), now)).toEqual([min(0), min(40)]);
  });

  it("has none when it never started", () => {
    expect(stepStretch({ id: "t1", title: "T", status: "pending", spent: 0 }, now)).toBeUndefined();
  });
});

describe("time worked on the Dashboard page", () => {
  it("is the active time across all steps when activity is known, and per goal the same way", () => {
    const goals: StatsGoal[] = [
      { id: "a", title: "A", status: "done", detours: [], tasks: [{ id: "t1", title: "T1", status: "done", spent: 600, startedAt: iso(0), finishedAt: iso(600) }] },
      { id: "b", title: "B", status: "done", detours: [], tasks: [{ id: "t1", title: "T1", status: "done", spent: 60, startedAt: iso(0), finishedAt: iso(60) }] },
    ];
    const s = projectStats(goals, new Date(min(2000)), [...every5(0, 55), ...every5(540, 595)]);
    expect(s.time.spent).toBe(120);
    expect(s.perGoal.map((g) => g.spent)).toEqual([120, 60]);
  });

  it("lists the longest steps by their working time, not the clock from start to finish", () => {
    // a: 600 minutes on the clock but only 120 of work; b: 90 minutes of steady work
    const goals: StatsGoal[] = [
      { id: "a", title: "A", status: "done", detours: [], tasks: [{ id: "t1", title: "Overnight", status: "done", spent: 600, startedAt: iso(0), finishedAt: iso(600) }] },
      { id: "b", title: "B", status: "done", detours: [], tasks: [{ id: "t1", title: "Steady", status: "done", spent: 90, startedAt: iso(1000), finishedAt: iso(1090) }] },
    ];
    const s = projectStats(goals, new Date(min(2000)), [...every5(0, 55), ...every5(540, 595), ...every5(1000, 1090)]);
    expect(s.longest.map((l) => [l.title, l.spent])).toEqual([["Overnight", 120], ["Steady", 90]]);
  });
});

describe("the clock while a step waits", () => {
  it("runs only while the AI or a helper works on it", () => {
    expect([...TIMED].sort()).toEqual(["in progress", "with a helper"]);
  });
});

describe("activity from the AI's replies", () => {
  it("is kept as 5-minute marks, each once, in order", () => {
    const book = emptyBook();
    addActivity(book, "2026-11-01T09:01:00.000Z");
    addActivity(book, "2026-11-01T09:03:00.000Z");
    addActivity(book, "2026-11-01T08:59:00.000Z");
    addActivity(book, "not a time");
    expect(book.active).toEqual([Date.parse("2026-11-01T08:55:00.000Z"), Date.parse("2026-11-01T09:00:00.000Z")]);
  });
});

describe("reply times from the chats", () => {
  const write = (lines: object[]) => {
    const file = join(tempDir("progressor-activity-"), "chat.jsonl");
    writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
    return file;
  };
  const reply = (at: string) => ({ type: "assistant", timestamp: at, message: { id: at, usage: { input_tokens: 1, output_tokens: 1 }, content: [] } });

  it("are recorded as the chat is read", () => {
    const book = emptyBook();
    collectTranscript(book, write([{ type: "user", timestamp: "2026-11-01T08:00:00.000Z" }, reply("2026-11-01T09:01:00.000Z")]));
    expect(book.active).toEqual([Date.parse("2026-11-01T09:00:00.000Z")]);
  });

  it("are read back once from chats counted before replies were timed", () => {
    const file = write([reply("2026-11-01T09:01:00.000Z"), reply("2026-11-01T10:12:00.000Z")]);
    const book = emptyBook();
    collectTranscript(book, file);
    delete book.active; // a book from before
    const marks = pastActivity(book);
    expect(marks).toEqual([Date.parse("2026-11-01T09:00:00.000Z"), Date.parse("2026-11-01T10:10:00.000Z")]);
    book.active = marks;
    expect(pastActivity(book)).toBeUndefined(); // already done
  });
});

describe("the reply times in the cost book", () => {
  it("are kept when the book is saved and read again", () => {
    const file = join(tempDir("progressor-book-"), "tokens.json");
    const book = emptyBook();
    addActivity(book, "2026-11-01T09:01:00.000Z");
    writeBook(file, book);
    expect(readBook(file).active).toEqual([Date.parse("2026-11-01T09:00:00.000Z")]);
  });
});

describe("the project's signs of activity", () => {
  it("read reply times back from the chats on the first look, and keep them", async () => {
    const { Project } = await import("../src/project.js");
    const root = tempDir("progressor-activity-project-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const chat = join(tempDir("progressor-activity-chat-"), "chat.jsonl");
    writeFileSync(chat, `${JSON.stringify({ type: "assistant", timestamp: "2026-11-01T09:01:00.000Z", message: { id: "m1", usage: { input_tokens: 1, output_tokens: 1 }, content: [] } })}\n`);
    const book = emptyBook();
    collectTranscript(book, chat);
    delete book.active; // counted before reply times were kept
    writeBook(join(root, ".progressor", "cost", "tokens.json"), book);
    expect(p.activity()).toContain(Date.parse("2026-11-01T09:00:00.000Z"));
    expect(p.costBook().active).toEqual([Date.parse("2026-11-01T09:00:00.000Z")]);
  });
});

describe("the plan's own housekeeping is no sign of work", () => {
  it("leaves out what a status call changes by itself (routines, stale claims), but keeps real changes", async () => {
    const { Project } = await import("../src/project.js");
    const root = tempDir("progressor-activity-auto-");
    let at = new Date("2026-11-01T09:00:00.000Z");
    const p = new Project({ root, session: { id: "s", pid: process.pid }, now: () => at });
    p.addGoal("Real work", [{ title: "Step" }]); // a change the AI made: counts
    at = new Date("2026-11-02T03:10:00.000Z"); // 08:40 in India, when the dashboard started
    p.transaction("get_status", () => {
      p.addGoal("Routine copy", [{ title: "Step" }]);
    });
    const marks = p.activity();
    expect(marks.some((m) => Math.abs(m - Date.parse("2026-11-01T09:00:00.000Z")) < 60_000)).toBe(true);
    expect(marks.some((m) => Math.abs(m - at.getTime()) < 60_000)).toBe(false);
  });
});
