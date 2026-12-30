// Settings › AI apps: each app init knows, as connected, older setup or not connected for a project,
// and Connect, which makes the same changes init makes for that app.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyChanges, launchFor, planInit } from "../src/init.js";
import { appStatuses, connectPlan } from "../src/connectedApps.js";
import { tempDir } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
const ADDRESS = "http://localhost:23682/mcp";
const write = (dir: string, file: string, text: string) => {
  mkdirSync(join(dir, file, ".."), { recursive: true });
  writeFileSync(join(dir, file), text);
};

function setup() {
  const root = tempDir("progressor-apps-");
  mkdirSync(join(root, ".progressor"));
  writeFileSync(join(root, ".progressor", "roadmap.md"), "# Roadmap\n");
  const home = tempDir("progressor-home-");
  return { root, home, opts: { home, config: undefined as Record<string, any> | undefined, env: {}, platform: "linux" as NodeJS.Platform } };
}
const state = (list: ReturnType<typeof appStatuses>, app: string) => list.find((a) => a.app === app)!;

describe("connected apps", () => {
  it("lists the six apps init knows, in a fixed order", () => {
    const { root, opts } = setup();
    expect(appStatuses(root, launch, opts).map((a) => a.app)).toEqual(["claude-code", "claude-desktop", "vscode", "cursor", "windsurf", "codex"]);
  });

  it("tells Claude Code connected, older setup or not connected, from every place its entry can be", () => {
    const { root, opts } = setup();
    expect(state(appStatuses(root, launch, opts), "claude-code").state).toBe("not connected");
    applyChanges(planInit(root, launch));
    expect(state(appStatuses(root, launch, opts), "claude-code").state).toBe("connected");
    const local = { projects: { [root]: { mcpServers: { progressor: { command: "cmd", args: ["/c", "progressor-mcp"] } } } } };
    expect(state(appStatuses(root, launch, { ...opts, config: local }), "claude-code").state).toBe("old");
    const user = { mcpServers: { progressor: { command: "npx", args: ["-y", "progressor-mcp"] } } };
    expect(state(appStatuses(root, launch, { ...opts, config: user }), "claude-code").state).toBe("old");
  });

  it("finds the other apps where init finds them, and says not found elsewhere", () => {
    const { root, home, opts } = setup();
    const before = appStatuses(root, launch, opts);
    for (const app of ["vscode", "cursor", "windsurf", "codex"]) expect(state(before, app)).toMatchObject({ state: "not found", canConnect: false });
    mkdirSync(join(root, ".vscode"));
    mkdirSync(join(home, ".cursor"));
    const after = appStatuses(root, launch, opts);
    expect(state(after, "vscode")).toMatchObject({ state: "not connected", canConnect: true });
    expect(state(after, "cursor")).toMatchObject({ state: "not connected", canConnect: true });
  });

  it("Connect writes the app's address entry, after which it shows connected", () => {
    const { root, home, opts } = setup();
    mkdirSync(join(root, ".vscode"));
    const plan = connectPlan(root, launch, "vscode", opts);
    expect(plan.changes.map((c) => c.path)).toEqual([join(root, ".vscode", "mcp.json")]);
    applyChanges(plan.changes);
    expect(JSON.parse(readFileSync(join(root, ".vscode", "mcp.json"), "utf8")).servers.progressor).toEqual({ type: "http", url: ADDRESS });
    expect(state(appStatuses(root, launch, opts), "vscode").state).toBe("connected");
    expect(connectPlan(root, launch, "vscode", opts).changes).toEqual([]);
    void home;
  });

  it("calls a command-style entry in an app's file, or in its settings for every project, an older setup that Connect upgrades", () => {
    const { root, home, opts } = setup();
    write(root, ".cursor/mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "npx", args: ["-y", "progressor-mcp"] } } }));
    expect(state(appStatuses(root, launch, opts), "cursor").state).toBe("old");
    applyChanges(connectPlan(root, launch, "cursor", opts).changes);
    expect(state(appStatuses(root, launch, opts), "cursor").state).toBe("connected");
    write(home, ".codex/config.toml", '[mcp_servers.progressor]\ncommand = "npx"\n');
    expect(state(appStatuses(root, launch, opts), "codex").state).toBe("old");
    const plan = connectPlan(root, launch, "codex", opts);
    expect(plan.changes.map((c) => c.path).sort()).toEqual([join(home, ".codex", "config.toml"), join(root, ".codex", "config.toml")].sort());
  });

  it("Claude Code's Connect is init for the folder, with the cmd /c and user-wide entries upgraded through claude", () => {
    const { root, opts } = setup();
    const config = { mcpServers: { progressor: { command: "npx" } }, projects: { [root]: { mcpServers: { progressor: { command: "cmd", args: ["/c", "progressor-mcp"] } } } } };
    const plan = connectPlan(root, launch, "claude-code", { ...opts, config });
    expect(plan.changes.map((c) => c.file)).toEqual(expect.arrayContaining([".claude/settings.json", "CLAUDE.md"]));
    expect(plan.changes.map((c) => c.file)).not.toContain(".progressor/roadmap.md");
    expect(plan.steps.map((s) => s.commands[1]![2])).toEqual(["--scope", "--scope"]);
    expect(plan.steps.flatMap((s) => s.commands.map((c) => c[3]))).toEqual(["local", "local", "user", "user"]);
  });

  it("shows Claude Desktop's project folder, and Connect points it at this one", () => {
    const { root, home } = setup();
    mkdirSync(join(home, ".config", "Claude"), { recursive: true });
    const opts = { home, config: undefined, env: {}, platform: "linux" as NodeJS.Platform };
    expect(state(appStatuses(root, launch, opts), "claude-desktop")).toMatchObject({ state: "not connected", canConnect: true });
    write(home, ".config/Claude/claude_desktop_config.json", JSON.stringify({ mcpServers: { progressor: { command: "progressor-mcp", args: [], env: { PROGRESSOR_ROOT: "/elsewhere" } } } }));
    const other = state(appStatuses(root, launch, opts), "claude-desktop");
    expect(other.state).toBe("elsewhere");
    expect(other.note).toContain("/elsewhere");
    applyChanges(connectPlan(root, launch, "claude-desktop", opts).changes);
    expect(state(appStatuses(root, launch, opts), "claude-desktop").state).toBe("connected");
  });

  it("without a shared process the other apps can't be connected from here", () => {
    const { root, home } = setup();
    mkdirSync(join(root, ".vscode"));
    const unshared = launchFor({ viaNpx: false, platform: "linux", shared: false });
    expect(state(appStatuses(root, unshared, { home, config: undefined, env: {}, platform: "linux" }), "vscode").canConnect).toBe(false);
  });
});
