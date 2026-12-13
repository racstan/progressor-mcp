import { describe, expect, it } from "vitest";
import { resolveTheme, savedTheme } from "../src/ui/theme.js";

describe("theme", () => {
  it("opens as Light when nothing is saved", () => {
    expect(resolveTheme(undefined, false)).toBe("light");
    expect(resolveTheme(undefined, true)).toBe("light");
  });
  it("reads an old saved 'light' or 'vibrant' as the new Light", () => {
    expect(savedTheme("light")).toBe("light");
    expect(savedTheme("vibrant")).toBe("light");
    expect(resolveTheme("vibrant", true)).toBe("light");
  });
  it("keeps Dark and System", () => {
    expect(savedTheme("dark")).toBe("dark");
    expect(savedTheme("system")).toBe("system");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("System follows the computer", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
  it("ignores values it does not know", () => {
    expect(savedTheme("purple")).toBeUndefined();
    expect(savedTheme(null)).toBeUndefined();
    expect(resolveTheme("purple", true)).toBe("light");
  });
});
