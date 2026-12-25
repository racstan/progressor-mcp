import { describe, expect, it } from "vitest";
import { chooseRoot, unsafeRoot } from "../src/root.js";

const posix = { home: "/home/dev", systemRoot: undefined, platform: "linux" as const };
const win = { home: String.raw`C:\Users\dev`, systemRoot: String.raw`C:\WINDOWS`, platform: "win32" as const };

describe("chooseRoot", () => {
  it("takes the open folder before PROGRESSOR_ROOT, which is for when no project folder is open", () => {
    const env = { PROGRESSOR_ROOT: "/p", CLAUDE_PROJECT_DIR: "/c" };
    expect(chooseRoot({ env, roots: ["file:///r"], cwd: "/cwd", platform: "linux" })).toBe("/r");
    expect(chooseRoot({ env, roots: undefined, cwd: "/cwd", platform: "linux" })).toBe("/c");
    expect(chooseRoot({ env: { PROGRESSOR_ROOT: "/p" }, roots: [], cwd: "/cwd", platform: "linux" })).toBe("/p");
  });

  it("passes over open folders that can't be the project, such as the home folder or a path from outside the container", () => {
    const usable = (f: string) => f !== "/home/dev" && f !== "/C:/Projects/shop";
    expect(chooseRoot({ env: { PROGRESSOR_ROOT: "/work/shop" }, roots: ["file:///home/dev", "file:///C:/Projects/shop"], cwd: "/", platform: "linux", usable })).toBe("/work/shop");
    expect(chooseRoot({ env: { PROGRESSOR_ROOT: "/p", CLAUDE_PROJECT_DIR: "/home/dev" }, roots: undefined, cwd: "/", platform: "linux", usable })).toBe("/p");
  });

  it("then the first folder the app reports", () => {
    expect(chooseRoot({ env: { CLAUDE_PROJECT_DIR: "/c" }, roots: ["file:///home/dev/shop", "file:///home/dev/other"], cwd: "/cwd", platform: "linux" })).toBe(
      "/home/dev/shop",
    );
  });

  it("skips reported roots that are not folders on this computer", () => {
    expect(chooseRoot({ env: {}, roots: ["https://example.com/repo", "file:///home/dev/shop"], cwd: "/cwd", platform: "linux" })).toBe("/home/dev/shop");
  });

  it("then CLAUDE_PROJECT_DIR, then the start folder", () => {
    expect(chooseRoot({ env: { CLAUDE_PROJECT_DIR: "/c" }, roots: [], cwd: "/cwd", platform: "linux" })).toBe("/c");
    expect(chooseRoot({ env: {}, roots: undefined, cwd: "/cwd", platform: "linux" })).toBe("/cwd");
  });
});

describe("unsafeRoot", () => {
  it("names the home folder, a drive or disk root, and the Windows folder", () => {
    expect(unsafeRoot("/home/dev", posix)).toMatch(/home folder/);
    expect(unsafeRoot("/home/dev/", posix)).toMatch(/home folder/);
    expect(unsafeRoot("/", posix)).toMatch(/top of a drive/);
    expect(unsafeRoot(String.raw`C:\Users\Dev`, win)).toMatch(/home folder/);
    expect(unsafeRoot("C:\\", win)).toMatch(/top of a drive/);
    expect(unsafeRoot(String.raw`C:\Windows\System32`, win)).toMatch(/Windows folder/);
  });

  it("names a folder Claude keeps ready for a new chat", () => {
    expect(unsafeRoot("/home/dev/.claude/spares/spare-a1", posix)).toMatch(/keeps ready/);
    expect(unsafeRoot(String.raw`D:\Conf\.claude\spares\spare-a1`, win)).toMatch(/keeps ready/);
    expect(unsafeRoot("/home/dev/shop/.claude/worktrees/x", posix)).toBeUndefined();
  });

  it("lets a project folder through", () => {
    expect(unsafeRoot("/home/dev/shop", posix)).toBeUndefined();
    expect(unsafeRoot(String.raw`C:\Users\dev\code\shop`, win)).toBeUndefined();
  });
});
