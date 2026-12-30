// Old setups (a command that starts a Progressor process for every chat, Windows' cmd /c entries, a
// prompt hook that starts Node on every message) are upgraded to the shared process's address entry,
// in the project, Claude Code's local entry and the user's own settings, instead of being kept as working.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyChanges, launchFor, planGlobal, planInit } from "../src/init.js";
import { Project } from "../src/project.js";
import { applySetup, missingChanges, missingSteps, planSetup } from "../src/setupFolder.js";
import { tempDir } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
const unshared = launchFor({ viaNpx: false, platform: "linux", shared: false });
const old = launchFor({ viaNpx: true, platform: "linux", shared: false });
const ADDRESS = "http://localhost:23682/mcp";

function plan(): string {
  const root = tempDir("progressor-upgrade-");
  mkdirSync(join(root, ".progressor"), { recursive: true });
  writeFileSync(join(root, ".progressor", "roadmap.md"), "# Roadmap\n");
  return root;
}
const write = (dir: string, file: string, text: string) => {
  mkdirSync(join(dir, file, ".."), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8");
const oldPrompt = { type: "command", command: "npx -y progressor-mcp hook prompt || exit 0" };
const oldStart = { type: "command", command: "npx -y progressor-mcp hook session-start || exit 0" };

describe("Set up upgrades an old project setup", () => {
  it("replaces a command-style server in .mcp.json with the address entry, keeping other servers", () => {
    const root = plan();
    applyChanges(planInit(root, old));
    const mcp = JSON.parse(read(root, ".mcp.json"));
    write(root, ".mcp.json", JSON.stringify({ mcpServers: { ...mcp.mcpServers, other: { command: "x" } } }));
    const change = missingChanges(root, launch, { home: tempDir("h-"), config: null }).find((c) => c.file === ".mcp.json")!;
    expect(change.what).toMatch(/^update/);
    const next = JSON.parse(change.contents!);
    expect(next.mcpServers.progressor).toEqual({ type: "http", url: ADDRESS });
    expect(next.mcpServers.other).toEqual({ command: "x" });
  });

  it("switches an old prompt hook to the address and keeps the session-start hook's text", () => {
    const root = plan();
    write(root, ".claude/settings.json", JSON.stringify({ hooks: { SessionStart: [{ hooks: [oldStart] }], UserPromptSubmit: [{ hooks: [oldPrompt] }] } }));
    const change = missingChanges(root, launch, { home: tempDir("h-"), config: null }).find((c) => c.file === ".claude/settings.json")!;
    expect(change.what).toContain("UserPromptSubmit");
    expect(change.what).not.toContain("SessionStart");
    const hooks = JSON.parse(change.contents!).hooks;
    expect(hooks.SessionStart).toEqual([{ hooks: [oldStart] }]);
    expect(hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "http", url: "http://localhost:23682/hook/prompt", timeout: 10 }] }]);
  });

  it("upgrades an old prompt hook where it lives, in the local settings, without adding one to the project's", () => {
    const root = plan();
    applyChanges(planInit(root, launch));
    write(root, ".claude/settings.local.json", '{\n  // mine\n  "hooks": { "UserPromptSubmit": [{ "hooks": [' + JSON.stringify(oldPrompt) + "] }] }\n}\n");
    const changes = missingChanges(root, launch, { home: tempDir("h-"), config: null });
    expect(changes.map((c) => c.file)).toEqual([".claude/settings.local.json"]);
    expect(changes[0]!.contents).toContain("// mine");
    expect(changes[0]!.contents).toContain("/hook/prompt");
    expect(changes[0]!.contents).not.toContain("npx");
  });

  it("leaves an old setup alone where there is no shared process to connect to", () => {
    const root = plan();
    applyChanges(planInit(root, old));
    expect(missingChanges(root, unshared, { home: tempDir("h-"), config: null })).toEqual([]);
    expect(missingSteps(root, unshared, { home: tempDir("h-"), config: { projects: { [root]: { mcpServers: { progressor: { command: "cmd", args: ["/c", "progressor-mcp"] } } } } } })).toEqual([]);
  });

  it("replaces Claude Code's Windows cmd /c entry for the folder with the address and the folder's path", () => {
    const root = plan();
    const config = { projects: { [root]: { mcpServers: { progressor: { type: "stdio", command: "cmd", args: ["/c", "progressor-mcp"] } } } } };
    const steps = missingSteps(root, launch, { home: tempDir("h-"), config });
    expect(steps).toHaveLength(1);
    expect(steps[0]!.commands).toEqual([
      ["mcp", "remove", "--scope", "local", "progressor"],
      ["mcp", "add", "--scope", "local", "--transport", "http", "progressor", `${ADDRESS}?root=${encodeURIComponent(root)}`],
    ]);
    // the old entry still counts as the folder's server: no second one in .mcp.json
    expect(missingChanges(root, launch, { home: tempDir("h-"), config }).map((c) => c.file)).not.toContain(".mcp.json");
    const done = { projects: { [root]: { mcpServers: { progressor: { type: "http", url: `${ADDRESS}?root=${encodeURIComponent(root)}` } } } } };
    expect(missingSteps(root, launch, { home: tempDir("h-"), config: done })).toEqual([]);
    expect(missingSteps(root, launch, { home: tempDir("h-"), config: {} })).toEqual([]);
  });

  it("lists and runs the claude steps with the file changes", () => {
    const root = plan();
    applyChanges(planInit(root, launch));
    const home = tempDir("h-");
    const config = { projects: { [root]: { mcpServers: { progressor: { command: "cmd", args: ["/c", "progressor-mcp"] } } } } };
    const project = new Project({ root, session: { id: "s", pid: process.pid } });
    const setup = planSetup(project, root, launch, { home, config, existingOnly: true });
    expect(setup.changes.map((c) => c.file)).not.toContain(".mcp.json");
    expect(setup.steps).toHaveLength(1);
    const ran: string[][] = [];
    applySetup(project, setup, (step) => {
      ran.push(...step.commands);
      return true;
    });
    expect(ran[1]).toContain("--transport");
  });
});

describe("init upgrades old global entries", () => {
  const home = () => tempDir("progressor-home-");

  it("replaces Claude Code's user-wide command entry with the address", () => {
    const { steps } = planGlobal(launch, { home: home(), config: { mcpServers: { progressor: { command: "npx", args: ["-y", "progressor-mcp"] } } } });
    expect(steps.map((s) => s.commands)).toEqual([
      [
        ["mcp", "remove", "--scope", "user", "progressor"],
        ["mcp", "add", "--scope", "user", "--transport", "http", "progressor", ADDRESS],
      ],
    ]);
    expect(planGlobal(launch, { home: home(), config: { mcpServers: { progressor: { type: "http", url: ADDRESS } } } }).steps).toEqual([]);
    expect(planGlobal(launch, { home: home(), config: undefined }).steps).toEqual([]);
  });

  it("switches the user's old prompt hook to the address, keeping their comments", () => {
    const h = home();
    write(h, ".claude/settings.json", '{\n  // my settings\n  "hooks": { "UserPromptSubmit": [{ "hooks": [' + JSON.stringify(oldPrompt) + "] }] }\n}\n");
    const { changes } = planGlobal(launch, { home: h, config: undefined });
    expect(changes).toHaveLength(1);
    expect(changes[0]!.path).toBe(join(h, ".claude", "settings.json"));
    expect(changes[0]!.contents).toContain("// my settings");
    expect(changes[0]!.contents).toContain("http://localhost:23682/hook/prompt");
    applyChanges(changes);
    expect(planGlobal(launch, { home: h, config: undefined }).changes).toEqual([]);
  });

  it("replaces command entries in Cursor's and Codex's settings for every project, and adds none", () => {
    const h = home();
    expect(planGlobal(launch, { home: h, config: undefined }).changes).toEqual([]);
    write(h, ".cursor/mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "cmd", args: ["/c", "npx", "-y", "progressor-mcp"] }, other: { url: "u" } } }));
    write(h, ".codex/config.toml", 'model = "x"\n\n[mcp_servers.progressor]\ncommand = "npx"\nargs = ["-y", "progressor-mcp"]\n\n[mcp_servers.progressor.env]\nA = "1"\n\n[other]\nb = 2\n');
    const { changes } = planGlobal(launch, { home: h, config: undefined });
    expect(changes.map((c) => c.path).sort()).toEqual([join(h, ".codex", "config.toml"), join(h, ".cursor", "mcp.json")].sort());
    applyChanges(changes);
    expect(JSON.parse(read(h, ".cursor/mcp.json")).mcpServers).toEqual({ progressor: { url: ADDRESS }, other: { url: "u" } });
    const toml = read(h, ".codex/config.toml");
    expect(toml).toContain(`[mcp_servers.progressor]\nurl = "${ADDRESS}"`);
    expect(toml).not.toContain("command");
    expect(toml).not.toContain("progressor.env");
    expect(toml).toContain('model = "x"');
    expect(toml).toContain("[other]");
    expect(planGlobal(launch, { home: h, config: undefined }).changes).toEqual([]);
  });

  it("reports a file it can't read instead of failing, and does nothing without a shared process", () => {
    const h = home();
    write(h, ".cursor/mcp.json", "{ // comment\n}");
    const result = planGlobal(launch, { home: h, config: undefined });
    expect(result.changes).toEqual([]);
    expect(result.problems[0]).toMatch(/mcp\.json/);
    write(h, ".claude/settings.json", JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [oldPrompt] }] } }));
    expect(planGlobal(unshared, { home: h, config: { mcpServers: { progressor: { command: "npx" } } } })).toEqual({ changes: [], steps: [], problems: [] });
    expect(existsSync(join(h, ".codex"))).toBe(false);
  });

  it("picks only Claude Code's or only the other apps' entries", () => {
    const h = home();
    write(h, ".cursor/mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "npx" } } }));
    const config = { mcpServers: { progressor: { command: "npx" } } };
    expect(planGlobal(launch, { home: h, config, only: "code" })).toMatchObject({ changes: [], steps: [{}] });
    expect(planGlobal(launch, { home: h, config, only: "apps" }).steps).toEqual([]);
    expect(planGlobal(launch, { home: h, config, only: "apps" }).changes).toHaveLength(1);
  });
});
