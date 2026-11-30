// Tokens per day: the cost book keeps a total for each day, read back from old chats once.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectTranscript, emptyBook, localDay, pastDaily, readBook, writeBook } from "../src/cost.js";
import { tempDir } from "./tmp.js";

const reply = (id: string, at: string, input: number, output: number) =>
  JSON.stringify({ type: "assistant", timestamp: at, message: { id, usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 10 }, content: [] } });

describe("tokens per day", () => {
  it("are added up by day as replies are read, each reply once", () => {
    const chat = join(tempDir("progressor-daily-"), "chat.jsonl");
    const at = "2026-11-01T09:01:00.000Z";
    writeFileSync(chat, [reply("m1", at, 100, 50), reply("m1", at, 100, 50), reply("m2", "2026-11-03T09:01:00.000Z", 1, 1)].map((l) => `${l}\n`).join(""));
    const book = emptyBook();
    collectTranscript(book, chat);
    expect(book.daily?.[localDay(Date.parse(at))]).toBe(160);
    expect(Object.values(book.daily ?? {}).reduce((n, v) => n + v, 0)).toBe(160 + 12);
  });

  it("are kept when the book is saved and read again; an old book without them still reads", () => {
    const dir = tempDir("progressor-daily-book-");
    const file = join(dir, "tokens.json");
    const book = emptyBook();
    book.daily = { "2026-11-01": 5 };
    writeBook(file, book);
    expect(readBook(file).daily).toEqual({ "2026-11-01": 5 });
    writeFileSync(file, JSON.stringify({ version: 1, chats: {}, goals: {}, other: {} }));
    expect(readBook(file).daily).toBeUndefined();
  });

  it("are read back from the chats on disk for a book that has none", () => {
    const chat = join(tempDir("progressor-daily-past-"), "chat.jsonl");
    const lines = `${reply("m1", "2026-11-01T09:01:00.000Z", 10, 5)}\n${reply("m2", "2026-11-02T09:01:00.000Z", 20, 5)}\n`;
    writeFileSync(chat, lines);
    const book = emptyBook();
    book.chats[chat] = { offset: Buffer.byteLength(lines) };
    const past = pastDaily(book);
    expect(past?.[localDay(Date.parse("2026-11-01T09:01:00.000Z"))]).toBe(25);
    expect(past?.[localDay(Date.parse("2026-11-02T09:01:00.000Z"))]).toBe(35);
    book.daily = {};
    expect(pastDaily(book)).toBeUndefined();
  });
});

describe("the project's tokens per day", () => {
  it("fills earlier days from the chats on the first look, and keeps them", async () => {
    const { Project } = await import("../src/project.js");
    const root = tempDir("progressor-daily-project-");
    const p = new Project({ root, session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    const chat = join(tempDir("progressor-daily-chat-"), "chat.jsonl");
    const lines = `${reply("m1", "2026-11-01T09:01:00.000Z", 10, 5)}\n`;
    writeFileSync(chat, lines);
    const book = emptyBook();
    book.chats[chat] = { offset: Buffer.byteLength(lines) };
    writeBook(join(root, ".progressor", "cost", "tokens.json"), book);
    const day = localDay(Date.parse("2026-11-01T09:01:00.000Z"));
    expect(p.dailyTokens()[day]).toBe(25);
    expect(p.costBook().daily?.[day]).toBe(25);
  });
});
