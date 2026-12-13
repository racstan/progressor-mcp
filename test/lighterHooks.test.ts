// Lighter hooks: a message with nothing new in its transcript leaves the cost file alone (no lock, no
// write, so the dashboard does not refresh), and the book drops what it no longer needs.
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_MARK_MS, KEEP_MARKS_DAYS, OLD_CHAT_DAYS, chatHasNews, collectChat, emptyBook, pruneBook } from "../src/cost.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const DAY = 86_400_000;
const reply = (id: string, input: number, at = "2026-12-01T10:00:00Z") =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { id, usage: { input_tokens: input, output_tokens: 0 }, content: [] } });
const lines = (...l: string[]) => l.map((x) => `${x}\n`).join("");

describe("whether a chat has anything new", () => {
  it("is false once the chat and its sub-agents are read to the end, true when either grows", () => {
    const dir = tempDir("progressor-news-");
    const main = join(dir, "abc.jsonl");
    writeFileSync(main, lines(reply("m1", 5)));
    const book = emptyBook();
    expect(chatHasNews(book, main)).toBe(true); // never read
    collectChat(book, main);
    expect(chatHasNews(book, main)).toBe(false);
    mkdirSync(join(dir, "abc", "subagents"), { recursive: true });
    const sub = join(dir, "abc", "subagents", "agent-x.jsonl");
    writeFileSync(sub, lines(reply("s1", 7)));
    expect(chatHasNews(book, main)).toBe(true); // a new sub-agent
    collectChat(book, main);
    expect(chatHasNews(book, main)).toBe(false);
    appendFileSync(sub, lines(reply("s2", 1)));
    expect(chatHasNews(book, main)).toBe(true);
    collectChat(book, main);
    appendFileSync(main, lines(reply("m2", 1)));
    expect(chatHasNews(book, main)).toBe(true);
  });

  it("is false for a transcript that is not there", () => {
    expect(chatHasNews(emptyBook(), join(tempDir("progressor-news-"), "gone.jsonl"))).toBe(false);
  });
});

describe("the hook's count", () => {
  it("does not write the cost file when the transcript has nothing new", () => {
    const root = tempDir("progressor-light-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const file = join(tempDir("progressor-light-t-"), "chat.jsonl");
    writeFileSync(file, lines(reply("m1", 10)));
    p.collectCost(file);
    const book = join(root, ".progressor", "cost", "tokens.json");
    const past = new Date(Date.now() - 60_000);
    utimesSync(book, past, past);
    const before = readFileSync(book, "utf8");
    p.collectCost(file);
    // file systems keep the time to a fraction of a millisecond (Linux gave 0.001 ms less)
    expect(Math.abs(statSync(book).mtimeMs - past.getTime())).toBeLessThan(1);
    expect(readFileSync(book, "utf8")).toBe(before);
    appendFileSync(file, lines(reply("m2", 5)));
    p.collectCost(file);
    expect(statSync(book).mtimeMs).toBeGreaterThan(past.getTime());
    expect(p.costBook().other.input).toBe(15);
  });

  it("still saves the place when the new lines hold no reply", () => {
    const root = tempDir("progressor-light-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const file = join(tempDir("progressor-light-t-"), "chat.jsonl");
    writeFileSync(file, lines(reply("m1", 10)));
    p.collectCost(file);
    appendFileSync(file, lines(JSON.stringify({ type: "user", message: { content: "hi" } })));
    p.collectCost(file);
    expect(p.costBook().chats[file]!.offset).toBe(statSync(file).size);
  });
});

describe("pruning the book", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");

  it("drops chats whose transcript is gone, and old chats read to the end", () => {
    const dir = tempDir("progressor-prune-");
    const live = join(dir, "live.jsonl");
    const old = join(dir, "old.jsonl");
    const oldUnread = join(dir, "old-unread.jsonl");
    const gone = join(dir, "gone.jsonl");
    for (const f of [live, old, oldUnread, gone]) writeFileSync(f, lines(reply("m", 1)));
    const book = emptyBook();
    for (const f of [live, old, oldUnread, gone]) collectChat(book, f);
    book.chats[oldUnread]!.offset = 0; // not read to the end: kept, so its lines are still counted once
    const long = new Date(now - (OLD_CHAT_DAYS + 1) * DAY);
    utimesSync(old, long, long);
    utimesSync(oldUnread, long, long);
    rmSync(gone);
    pruneBook(book, now);
    expect(Object.keys(book.chats).sort()).toEqual([live, oldUnread].sort());
  });

  it("keeps activity marks only for the last KEEP_MARKS_DAYS days", () => {
    const book = emptyBook();
    const mark = (daysAgo: number) => Math.floor((now - daysAgo * DAY) / ACTIVITY_MARK_MS) * ACTIVITY_MARK_MS;
    book.active = [mark(KEEP_MARKS_DAYS + 10), mark(KEEP_MARKS_DAYS + 1), mark(KEEP_MARKS_DAYS - 1), mark(0)];
    pruneBook(book, now);
    expect(book.active).toEqual([mark(KEEP_MARKS_DAYS - 1), mark(0)]);
  });

  it("leaves a book with nothing to drop as it was", () => {
    const book = emptyBook();
    book.active = [];
    const before = JSON.stringify(book);
    pruneBook(book, now);
    expect(JSON.stringify(book)).toBe(before);
  });
});
