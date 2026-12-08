// Which AI app a chat comes from, and the notice for the ones without hooks.
import { describe, expect, it } from "vitest";
import { appCard, appFor, appNoticeLine } from "../src/apps.js";

describe("knowing the app", () => {
  it.each([
    ["claude-code", "claude-code", true],
    ["Claude Code", "claude-code", true],
    ["claude-ai", "claude-desktop", false],
    ["cursor-vscode", "cursor", false],
    ["Visual Studio Code", "vscode", false],
    ["windsurf-client", "windsurf", false],
    ["codex-mcp-client", "codex", false],
  ])("%s is %s", (name, id, hooks) => {
    expect(appFor(name)).toMatchObject({ id, hooks });
  });
  it("names an unknown app as it named itself, and copes with none", () => {
    expect(appFor("zed")).toMatchObject({ id: "other", label: "zed", hooks: false });
    expect(appFor(undefined).label).toBe("your AI app");
    expect(appFor("x".repeat(80)).label).toBe("your AI app");
  });
});

describe("the notice", () => {
  it("is none for Claude Code", () => {
    expect(appNoticeLine(appFor("claude-code"))).toBeUndefined();
    expect(appCard(appFor("claude-code"))).toBeUndefined();
  });
  it("is none for an app it does not know", () => {
    expect(appNoticeLine(appFor("zed"))).toBeUndefined();
  });
  it("tells the AI what to do instead and to say it once", () => {
    const line = appNoticeLine(appFor("cursor-vscode"))!;
    expect(line).toContain("Cursor");
    expect(line).toContain("get_status");
    expect(line).toContain("once");
  });
  it("gives a card with what works, what is missing and what to do", () => {
    const card = appCard(appFor("codex"))!;
    expect(card.label).toBe("Codex");
    expect(card.works.length).toBeGreaterThan(0);
    expect(card.missing.length).toBeGreaterThan(0);
    expect(card.todo).toContain("get_status");
  });
});
