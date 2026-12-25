// A button without a type submits the form it is in, so a choice (Likely, Severe) in a form sent it at once.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const UI = join(__dirname, "..", "src", "ui");
const files = readdirSync(UI, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
/** Each button's opening tag, near enough: up to its line's end, or the few lines a long one is split over. */
const untyped = (text: string) => [...text.matchAll(/<button\b(?:[^\n]*|\s*\n(?:\s+[a-zA-Z-]+=.*\n)+)/g)].map((m) => m[0]).filter((b) => !/\btype=/.test(b));

describe("buttons in forms", () => {
  it("say their type, so only the submit button sends the form", () => {
    const bad = files.flatMap((f) => [...readFileSync(join(UI, f), "utf8").matchAll(/<form\b[\s\S]*?<\/form>/g)].flatMap((m) => untyped(m[0]).map((b) => `${f}: ${b.trim()}`)));
    expect(bad).toEqual([]);
  });

  it("that are choices never send a form, wherever they are used", () => {
    const bad = files.flatMap((f) => untyped(readFileSync(join(UI, f), "utf8")).filter((b) => /role="radio"/.test(b)).map((b) => `${f}: ${b.trim()}`));
    expect(bad).toEqual([]);
  });
});
