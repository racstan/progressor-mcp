// `progressor-mcp uninstall`: takes out everything init added, in every project and app, plus the background process.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { applyChanges, appTargets, launchFor, planApp, planInit } from "../src/init.js";
import { runUninstall } from "../src/uninstallCommand.js";
import { tempDir } from "./tmp.js";

const launch = launchFor({ viaNpx: false, platform: "linux" });
let home: string;
let a: string;
let b: string;
let registry: string;
let said: string[];
let daemon: { installed: boolean; calls: string[] };

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const setUp = (root: string) => {
  applyChanges(planInit(root, launch));
  for (const t of appTargets({ root, home })) {
    const c = planApp(root, launch, t);
    if (c) applyChanges([c]);
  }
};
const run = (args: string[], extra: Record<string, unknown> = {}) =>
  runUninstall(args, {
    home,
    registryFile: registry,
    platform: "linux",
    env: {},
    log: (s: string) => said.push(s),
    daemon: { installed: () => daemon.installed, uninstall: async () => (daemon.calls.push("uninstall"), "It no longer starts when you log in.") },
    claudeConfig: () => undefined,
    runClaude: () => true,
    ...extra,
  });

beforeEach(() => {
  home = tempDir("progressor-un-home-");
  a = tempDir("progressor-un-a-");
  b = tempDir("progressor-un-b-");
  registry = join(home, ".progressor", "projects.json");
  said = [];
  daemon = { installed: true, calls: [] };
  mkdirSync(join(home, ".codeium", "windsurf"), { recursive: true });
  mkdirSync(join(a, ".vscode"), { recursive: true });
  setUp(a);
  setUp(b);
  write(registry, JSON.stringify({ projects: [a, b].map((root) => ({ id: root, name: "p", root })) }));
});

describe("uninstall", () => {
  it("shows what it would do and changes nothing without --yes when nobody can answer", async () => {
    expect(await run([a])).toBe(1);
    expect(existsSync(join(a, ".mcp.json"))).toBe(true);
    expect(said.join("\n")).toMatch(/--yes/);
  });

  it("takes Progressor out of the folder, every registered project, the apps and the login entry", async () => {
    expect(readFileSync(join(home, ".codeium", "windsurf", "mcp_config.json"), "utf8")).toContain("progressor");
    expect(await run([a, "--yes"])).toBe(0);
    for (const root of [a, b]) {
      expect(existsSync(join(root, ".mcp.json"))).toBe(false);
      expect(existsSync(join(root, ".claude", "settings.json"))).toBe(false);
      expect(existsSync(join(root, "CLAUDE.md"))).toBe(false);
      expect(existsSync(join(root, "AGENTS.md"))).toBe(false);
      expect(existsSync(join(root, ".progressor", "roadmap.md"))).toBe(true);
    }
    expect(existsSync(join(a, ".vscode", "mcp.json"))).toBe(false);
    expect(existsSync(join(home, ".codeium", "windsurf", "mcp_config.json"))).toBe(false);
    expect(daemon.calls).toEqual(["uninstall"]);
    expect(existsSync(registry)).toBe(true);
    expect(said.join("\n")).toMatch(/--delete-settings/);
  });

  it("deletes the settings folder only when asked", async () => {
    expect(await run([a, "--yes", "--delete-settings"])).toBe(0);
    expect(existsSync(join(home, ".progressor"))).toBe(false);
    expect(existsSync(join(a, ".progressor"))).toBe(true);
  });

  it("leaves a project's own settings, notes and comments alone", async () => {
    write(join(a, ".claude", "settings.json"), `{\n  // mine\n  "theme": "dark",\n  "hooks": {}\n}\n`);
    write(join(a, "CLAUDE.md"), "# Mine\n\nUse tabs.\n");
    applyChanges(planInit(a, launch));
    expect(await run([a, "--yes"])).toBe(0);
    expect(readFileSync(join(a, ".claude", "settings.json"), "utf8")).toContain("// mine");
    expect(readFileSync(join(a, "CLAUDE.md"), "utf8")).toBe("# Mine\n\nUse tabs.\n");
  });

  it("says so when there is nothing to remove", async () => {
    daemon.installed = false;
    expect(await run([a, "--yes"])).toBe(0);
    said = [];
    expect(await run([a, "--yes"], { daemon: { installed: () => false, uninstall: async () => "" } })).toBe(0);
    expect(said.join("\n")).toMatch(/nothing to remove/i);
  });
});
