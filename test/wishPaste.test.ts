import { describe, expect, it } from "vitest";
import { isLongWish, pastedPictures } from "../src/ui/wishPaste.js";

const item = (type: string, kind = "file") => ({ kind, type, getAsFile: () => new File(["x"], "image.png", { type }) });

describe("pastedPictures", () => {
  it("takes pasted pictures and names them by when they were pasted", () => {
    const files = pastedPictures([item("image/png"), item("image/jpeg")], new Date("2026-12-09T10:20:30Z"));
    expect(files.map((f) => f.name)).toEqual(["pasted-picture-20261209-102030.png", "pasted-picture-20261209-102030-2.jpg"]);
    expect(files[0]!.type).toBe("image/png");
  });
  it("leaves text and other files to the text box", () => {
    expect(pastedPictures([item("text/plain", "string"), item("application/pdf")])).toEqual([]);
  });
});

describe("isLongWish", () => {
  it("folds wishes that are many characters or many lines", () => {
    expect(isLongWish("short")).toBe(false);
    expect(isLongWish("x".repeat(361))).toBe(true);
    expect(isLongWish("a\nb\nc\nd\ne")).toBe(false);
    expect(isLongWish("a\nb\nc\nd\ne\nf")).toBe(true);
  });
});
