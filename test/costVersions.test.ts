import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COST_UPGRADES, COST_VERSION, type CostBook, emptyBook, readBook, writeBook } from "../src/cost.js";
import { tempDir } from "./tmp.js";

const file = () => join(tempDir("progressor-cost-versions-"), "tokens.json");
const usage = (input: number) => ({ input, output: 1, cacheWrite: 0, cacheRead: 0 });
const raw = (f: string) => JSON.parse(readFileSync(f, "utf8"));

describe("the cost file across versions", () => {
  it("is version 1 now, with one upgrade step per version", () => {
    expect(COST_VERSION).toBe(1);
    expect(COST_UPGRADES.map((s) => s.to)).toEqual([1]);
  });

  it("upgrades a book from before versions, keeping every count", () => {
    const f = file();
    const old = { chats: { c: { offset: 10, goal: "g" } }, goals: { g: { usage: usage(50), steps: { t1: usage(50) } } }, other: usage(7) };
    writeFileSync(f, JSON.stringify(old));
    const book = readBook(f);
    expect(book.version).toBe(1);
    expect(book.goals.g!.usage.input).toBe(50);
    expect(book.goals.g!.steps.t1!.input).toBe(50);
    expect(book.chats.c!.offset).toBe(10);
    expect(book.other.input).toBe(7);
    // Saving keeps a copy of the old file first, then writes the upgraded book.
    writeBook(f, book);
    expect(raw(`${f}.v0`)).toEqual(old);
    expect(raw(f).version).toBe(1);
    expect(raw(f).goals.g.usage.input).toBe(50);
  });

  it("runs an upgrade step written for a later version", () => {
    const f = file();
    writeFileSync(f, JSON.stringify({ version: 1, chats: {}, goals: { g: { usage: usage(3), steps: {} } }, other: usage(0) }));
    const steps = [...COST_UPGRADES, { to: 2, run: (d: Record<string, unknown>) => ({ ...d, renamed: true }) }];
    const book = readBook(f, { steps, current: 2 }) as CostBook & { renamed?: boolean };
    expect(book.renamed).toBe(true);
    expect(book.version).toBe(2);
    expect(book.goals.g!.usage.input).toBe(3);
  });

  it("keeps a damaged file as a .broken copy instead of losing it", () => {
    const f = file();
    writeFileSync(f, '{"version": 1, "goals": {"g"');
    expect(readBook(f)).toEqual(emptyBook());
    expect(readFileSync(`${f}.broken`, "utf8")).toBe('{"version": 1, "goals": {"g"');
    writeBook(f, emptyBook());
    expect(readFileSync(`${f}.broken`, "utf8")).toBe('{"version": 1, "goals": {"g"');
  });

  it("reads a newer Progressor's book but never writes over it", () => {
    const f = file();
    const newer = { version: 9, chats: {}, goals: { g: { usage: usage(40), steps: {} } }, other: usage(1), extra: { kept: true } };
    writeFileSync(f, JSON.stringify(newer));
    const book = readBook(f);
    expect(book.goals.g!.usage.input).toBe(40);
    expect(writeBook(f, { ...book, other: usage(999) })).toBe(false);
    expect(raw(f)).toEqual(newer);
  });

  it("writes a current book as before", () => {
    const f = file();
    expect(writeBook(f, emptyBook())).toBe(true);
    expect(raw(f)).toEqual(emptyBook());
    expect(existsSync(`${f}.v0`)).toBe(false);
  });
});
