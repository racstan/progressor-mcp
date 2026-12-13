import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { type Launch, applyChanges, hooksAdvice, usesSharedProcess, installedProgram, launchFor, localUrl, sharedWanted, onPath, planInit, planLocal, planLocalRemove, planRemove, startedViaNpx, startedViaUvx, typedCommand } from "../src/init.js";
import { stripJsonComments } from "../src/jsonc.js";
import { tempDir } from "./tmp.js";

let root: string;
// The way before the shared background process, still used where there is none (sharedWanted)
const global: Launch = launchFor({ viaNpx: false, platform: "linux", shared: false });
const npx: Launch = launchFor({ viaNpx: true, platform: "linux", shared: false });
const windows: Launch = launchFor({ viaNpx: false, platform: "win32", shared: false });
// The shared background process (memory rule s11)
const shared: Launch = launchFor({ viaNpx: false, platform: "linux" });
const sharedWindows: Launch = launchFor({ viaNpx: false, platform: "win32" });

const read = (path: string) => readFileSync(join(root, path), "utf8");
const json = (path: string) => JSON.parse(read(path));
const write = (path: string, text: string) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};
const init = (launch = global) => applyChanges(planInit(root, launch));

beforeEach(() => {
  root = tempDir("progressor-init-");
});

describe("how Progressor is started", () => {
  it("tells an npx start from a global install, on Windows and elsewhere", () => {
    expect(startedViaNpx(String.raw`C:\Users\dev\AppData\Local\npm-cache\_npx\1a2b\node_modules\progressor-mcp\dist\cli.js`)).toBe(true);
    expect(startedViaNpx("/home/dev/.npm/_npx/1a2b/node_modules/progressor-mcp/dist/cli.js")).toBe(true);
    expect(startedViaNpx(String.raw`C:\Users\dev\AppData\Roaming\npm\node_modules\progressor-mcp\dist\cli.js`)).toBe(false);
    expect(startedViaNpx("/usr/lib/node_modules/progressor-mcp/dist/cli.js")).toBe(false);
  });

  it("uses the global command, or npx, the same on every system for the shared server entry", () => {
    const plain = { command: "progressor-mcp", args: [] };
    expect(global).toEqual({ server: plain, hook: "progressor-mcp hook", hub: "http://localhost:4747", shared: false, mcp: plain });
    const viaNpx = { command: "npx", args: ["-y", "progressor-mcp"] };
    expect(npx).toEqual({ server: viaNpx, hook: "npx -y progressor-mcp hook", hub: "http://localhost:4747", shared: false, mcp: viaNpx });
    expect(launchFor({ viaNpx: false, platform: "linux", port: 4800 }).hub).toBe("http://localhost:4800");
    expect(global.local).toBeUndefined();
    expect(windows.server).toEqual({ command: "progressor-mcp", args: [] });
  });

  it("wraps the command in cmd /c for this computer only on Windows", () => {
    expect(windows.local).toEqual({ command: "cmd", args: ["/c", "progressor-mcp"] });
    expect(launchFor({ viaNpx: true, platform: "win32" }).local).toEqual({ command: "cmd", args: ["/c", "npx", "-y", "progressor-mcp"] });
  });
});

describe("started from the Python package", () => {
  it("knows uvx from the Python launcher's note", () => {
    expect(startedViaUvx({ PROGRESSOR_INSTALL: "uvx" })).toBe(true);
    expect(startedViaUvx({ PROGRESSOR_INSTALL: "pip" })).toBe(false);
    expect(startedViaUvx({})).toBe(false);
  });

  it("uses uvx for the server and the hooks, with no cmd /c on Windows", () => {
    const uvx = launchFor({ viaNpx: false, viaUvx: true, platform: "linux", shared: false });
    const server = { command: "uvx", args: ["progressor-mcp"] };
    expect(uvx).toEqual({ server, hook: "uvx progressor-mcp hook", hub: "http://localhost:4747", shared: false, mcp: server });
    expect(launchFor({ viaNpx: false, viaUvx: true, platform: "win32" }).local).toBeUndefined();
  });

  it("names the command to type for the way it was started", () => {
    expect(typedCommand(launchFor({ viaNpx: false, viaUvx: true, platform: "win32" }))).toBe("uvx progressor-mcp");
    expect(typedCommand(npx)).toBe("npx -y progressor-mcp");
    expect(typedCommand(windows)).toBe("progressor-mcp");
  });
});

describe("a hook that starts fast", () => {
  it("runs the installed program instead of npx when Progressor is installed, on Linux and Windows", () => {
    const linux = launchFor({ viaNpx: true, platform: "linux", installed: true });
    expect(linux.hook).toBe("progressor-mcp hook");
    expect(linux.server).toEqual({ command: "npx", args: ["-y", "progressor-mcp"] }); // the server entry is left as it was started
    const win = launchFor({ viaNpx: true, platform: "win32", installed: true });
    expect(win.hook).toBe("progressor-mcp hook"); // hooks run in a shell: no cmd /c
    expect(launchFor({ viaNpx: true, platform: "linux", installed: false }).hook).toBe("npx -y progressor-mcp hook");
  });

  it("knows an installed program from the npx copy npx puts on PATH for itself", () => {
    write("npm/progressor-mcp.cmd", "");
    write("npm-cache/_npx/1a2b/node_modules/.bin/progressor-mcp.cmd", "");
    write("proj/node_modules/.bin/progressor-mcp", "");
    write("bin/progressor-mcp", "");
    const npxBin = join(root, "npm-cache", "_npx", "1a2b", "node_modules", ".bin");
    const localBin = join(root, "proj", "node_modules", ".bin");
    expect(installedProgram({ Path: `${npxBin}${delimiter}${join(root, "npm")}`, PATHEXT: ".CMD" }, "win32")).toBe(true);
    expect(installedProgram({ Path: npxBin, PATHEXT: ".CMD" }, "win32")).toBe(false);
    expect(installedProgram({ PATH: localBin }, "linux")).toBe(false);
    expect(installedProgram({ PATH: `${localBin}${delimiter}${join(root, "bin")}` }, "linux")).toBe(true);
    expect(installedProgram({}, "linux")).toBe(false);
  });

  it("replaces an npx hook with the installed program's when set up again", () => {
    init(npx);
    expect(json(".claude/settings.json").hooks.SessionStart[0].hooks[0].command).toBe("npx -y progressor-mcp hook session-start || exit 0");
    init(launchFor({ viaNpx: true, platform: "linux", installed: true }));
    const hooks = json(".claude/settings.json").hooks;
    expect(hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "http", url: "http://localhost:4747/hook/prompt", timeout: 10 }] }]);
    expect(hooks.SessionStart).toEqual([{ hooks: [{ type: "command", command: "progressor-mcp hook session-start || exit 0" }] }]);
  });
});

describe("onPath", () => {
  it("finds a command in a PATH folder, with Windows' extensions on Windows", () => {
    write("bin/progressor-mcp", "");
    write("win/progressor-mcp.CMD", "");
    const bin = join(root, "bin");
    const win = join(root, "win");
    expect(onPath("progressor-mcp", { PATH: `/nowhere${delimiter}${bin}` }, "linux")).toBe(true);
    expect(onPath("cmd", { PATH: bin }, "linux")).toBe(false);
    expect(onPath("progressor-mcp", { Path: win, PATHEXT: ".COM;.EXE;.CMD" }, "win32")).toBe(true);
    expect(onPath("progressor-mcp", { PATH: win }, "linux")).toBe(false);
    expect(onPath(join(bin, "progressor-mcp"), {}, "linux")).toBe(true);
    expect(onPath("progressor-mcp", {}, "linux")).toBe(false);
  });
});

describe("the Windows launcher for this computer", () => {
  const add = ["mcp", "add", "--scope", "local", "progressor", "--", "cmd", "/c", "progressor-mcp"];
  const remove = ["mcp", "remove", "--scope", "local", "progressor"];
  const config = (key: string, server: unknown) => ({ projects: { [key]: { mcpServers: { progressor: server } } } });

  it("registers the cmd /c command in Claude Code's local settings for this folder", () => {
    expect(planLocal(root, windows, undefined)?.commands).toEqual([add]);
    expect(planLocal(root, windows, {})?.commands).toEqual([add]);
  });

  it("does nothing when it is already registered, whichever slashes the folder is written with", () => {
    const local = { type: "stdio", command: "cmd", args: ["/c", "progressor-mcp"], env: {} };
    expect(planLocal(root, windows, config(root, local))).toBeUndefined();
    expect(planLocal(String.raw`C:\Users\dev\app`, windows, config("C:/Users/dev/app", local))).toBeUndefined();
  });

  it("replaces a local entry that starts Progressor another way", () => {
    const old = { type: "stdio", command: "cmd", args: ["/c", "npx", "-y", "progressor-mcp"], env: {} };
    expect(planLocal(root, windows, config(root, old))?.commands).toEqual([remove, add]);
  });

  it("is not needed outside Windows", () => {
    expect(planLocal(root, global, {})).toBeUndefined();
  });

  it("is taken out again by --remove", () => {
    expect(planLocalRemove(root, config(root, { command: "cmd", args: ["/c", "progressor-mcp"] }))?.commands).toEqual([remove]);
    expect(planLocalRemove(root, {})).toBeUndefined();
    expect(planLocalRemove(root, undefined)).toBeUndefined();
  });
});

describe("init", () => {
  it("leaves .mcp.json alone without the server, for an app that already runs Progressor", () => {
    const changes = planInit(root, global, { server: false });
    expect(changes.map((c) => c.file)).toEqual([".claude/settings.json", "CLAUDE.md", "AGENTS.md", ".progressor/roadmap.md", ".progressor/.gitignore"]);
    applyChanges(changes);
    expect(existsSync(join(root, ".mcp.json"))).toBe(false);
    expect(planInit(root, global, { server: false })).toEqual([]);
  });

  it("sets up a fresh project: server, hooks, a note for the Agent, an empty Roadmap kept out of git", () => {
    const changes = planInit(root, global);
    expect(changes.map((c) => c.file)).toEqual([".mcp.json", ".claude/settings.json", "CLAUDE.md", "AGENTS.md", ".progressor/roadmap.md", ".progressor/.gitignore"]);
    applyChanges(changes);

    expect(json(".mcp.json")).toEqual({ mcpServers: { progressor: { command: "progressor-mcp", args: [] } } });
    expect(json(".claude/settings.json")).toEqual({
      hooks: {
        SessionStart: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-start || exit 0" }] }],
        UserPromptSubmit: [{ hooks: [{ type: "command", command: "progressor-mcp hook prompt || exit 0" }] }],
        Stop: [{ hooks: [{ type: "command", command: "progressor-mcp hook stop || exit 0" }] }],
        SessionEnd: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-end || exit 0" }] }],
      },
    });
    expect(read("CLAUDE.md")).toMatch(/^<!-- progressor:start -->\n## Progressor\n[\s\S]*get_status[\s\S]*<!-- progressor:end -->\n$/);
    expect(read("AGENTS.md")).toBe(read("CLAUDE.md"));
    expect(read(".progressor/roadmap.md")).toBe("# Roadmap\n");
  });

  it("adds the note to an AGENTS.md that other apps already read, keeping what is there", () => {
    write("AGENTS.md", "# Agents\n\nRun npm test.\n");
    init();
    expect(read("AGENTS.md")).toMatch(/^# Agents\n\nRun npm test\.\n\n<!-- progressor:start -->[\s\S]*<!-- progressor:end -->\n$/);
  });

  it("changes nothing the second time", () => {
    init();
    expect(planInit(root, global)).toEqual([]);
  });

  it("keeps everything else in existing files", () => {
    write(".mcp.json", JSON.stringify({ mcpServers: { github: { command: "gh-mcp" } }, other: 1 }));
    write(
      ".claude/settings.json",
      JSON.stringify({ model: "opus", hooks: { SessionStart: [{ matcher: "startup", hooks: [{ type: "command", command: "echo hi" }] }] } }),
    );
    write("CLAUDE.md", "# My project\n\nUse tabs.\n");
    write(".progressor/roadmap.md", "# Roadmap\n\n## Goals\n\n- [ ] [A](goals/a.md) ^a\n");
    init();

    expect(json(".mcp.json")).toEqual({
      mcpServers: { github: { command: "gh-mcp" }, progressor: { command: "progressor-mcp", args: [] } },
      other: 1,
    });
    const settings = json(".claude/settings.json");
    expect(settings.model).toBe("opus");
    expect(settings.hooks.SessionStart).toEqual([
      { matcher: "startup", hooks: [{ type: "command", command: "echo hi" }] },
      { hooks: [{ type: "command", command: "progressor-mcp hook session-start || exit 0" }] },
    ]);
    expect(read("CLAUDE.md")).toMatch(/^# My project\n\nUse tabs\.\n\n<!-- progressor:start -->/);
    expect(read(".progressor/roadmap.md")).toContain("^a");
  });

  it("writes a command to .mcp.json that works on every system, even when run on Windows", () => {
    applyChanges(planInit(root, windows));
    expect(json(".mcp.json")).toEqual({ mcpServers: { progressor: { command: "progressor-mcp", args: [] } } });
  });

  it("replaces a Windows-only cmd /c entry from an older setup", () => {
    write(".mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "cmd", args: ["/c", "progressor-mcp"] } } }));
    const changes = planInit(root, global);
    expect(changes.find((c) => c.file === ".mcp.json")?.what).toBe('update the "progressor" MCP server (progressor-mcp)');
    applyChanges(changes);
    expect(json(".mcp.json").mcpServers.progressor).toEqual({ command: "progressor-mcp", args: [] });
  });

  it("switches from npx to the global command when run again after a global install", () => {
    init(npx);
    const changes = planInit(root, global);
    expect(changes.map((c) => c.file)).toEqual([".mcp.json", ".claude/settings.json"]);
    applyChanges(changes);
    expect(json(".mcp.json").mcpServers.progressor.command).toBe("progressor-mcp");
    expect(json(".claude/settings.json").hooks.SessionStart).toEqual([
      { hooks: [{ type: "command", command: "progressor-mcp hook session-start || exit 0" }] },
    ]);
  });

  it("refuses to touch a settings file it cannot read", () => {
    write(".claude/settings.json", "{ not json");
    expect(() => planInit(root, global)).toThrow(/\.claude[\\/]settings\.json is not valid JSON/);
  });
});

describe("hooks for the shared process (memory rule s11)", () => {
  it("replaces the prompt and stop commands of an older setup with http hooks, once", () => {
    write(
      ".claude/settings.json",
      JSON.stringify({
        hooks: {
          UserPromptSubmit: [{ hooks: [{ type: "command", command: "progressor-mcp hook prompt" }, { type: "command", command: "echo mine" }] }],
          Stop: [{ hooks: [{ type: "command", command: "npx -y progressor-mcp hook stop" }] }],
        },
      }),
    );
    const changes = planInit(root, shared);
    expect(changes.find((c) => c.file === ".claude/settings.json")?.what).toMatch(/update the UserPromptSubmit hook \(posting to http:\/\/localhost:4747\/hook\/prompt\)/);
    applyChanges(changes);
    const hooks = json(".claude/settings.json").hooks;
    expect(hooks.UserPromptSubmit).toEqual([
      { hooks: [{ type: "command", command: "echo mine" }] },
      { hooks: [{ type: "http", url: "http://localhost:4747/hook/prompt", timeout: 10 }] },
    ]);
    expect(hooks.Stop).toEqual([{ hooks: [{ type: "http", url: "http://localhost:4747/hook/stop", timeout: 10 }] }]);
    expect(planInit(root, shared).map((c) => c.file)).not.toContain(".claude/settings.json");
  });

  it("tells a project set up for the shared process from an older one", () => {
    const home = tempDir("progressor-home-");
    expect(usesSharedProcess(root, home)).toBe(false);
    write(".claude/settings.json", JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "progressor-mcp hook prompt" }] }] } }));
    expect(usesSharedProcess(root, home)).toBe(false);
    init(shared);
    expect(usesSharedProcess(root, home)).toBe(true);
  });

  it("takes the http hooks out again with --remove", () => {
    init(shared);
    applyChanges(planRemove(root));
    expect(existsSync(join(root, ".claude/settings.json"))).toBe(false);
  });
});

describe("moving a project to the shared process (memory rule s11)", () => {
  const remove = ["mcp", "remove", "--scope", "local", "progressor"];
  const config = (key: string, server: unknown) => ({ projects: { [key]: { mcpServers: { progressor: server } } } });

  it("is the way wherever there is a background process: not with the dashboard off or in a container", () => {
    expect(sharedWanted({})).toBe(true);
    expect(sharedWanted({ PROGRESSOR_DASHBOARD: "off" })).toBe(false);
    expect(sharedWanted({ PROGRESSOR_CONTAINER: "1" })).toBe(false);
  });

  it("writes the shared process's address to .mcp.json, the same on every system and with its port", () => {
    const changes = planInit(root, sharedWindows);
    expect(changes.find((c) => c.file === ".mcp.json")?.what).toBe('add the "progressor" MCP server (connecting to the shared background process at http://localhost:4747/mcp)');
    applyChanges(changes);
    expect(json(".mcp.json")).toEqual({ mcpServers: { progressor: { type: "http", url: "http://localhost:4747/mcp" } } });
    expect(planInit(root, shared)).toEqual([]);
    expect(launchFor({ viaNpx: false, platform: "linux", port: 4800 }).mcp).toEqual({ type: "http", url: "http://localhost:4800/mcp" });
  });

  it("switches a project set up the old way, server and hooks, and keeps the session-start command", () => {
    init(global);
    const home = tempDir("progressor-home-");
    expect(usesSharedProcess(root, home)).toBe(false);
    const changes = planInit(root, shared);
    expect(changes.map((c) => c.file)).toEqual([".mcp.json", ".claude/settings.json"]);
    applyChanges(changes);
    expect(usesSharedProcess(root, home)).toBe(true);
    const hooks = json(".claude/settings.json").hooks;
    expect(hooks.SessionStart).toEqual([{ hooks: [{ type: "command", command: "progressor-mcp hook session-start || exit 0" }] }]);
    expect(hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "http", url: "http://localhost:4747/hook/prompt", timeout: 10 }] }]);
  });

  it("goes back to the old way where there is no shared process", () => {
    init(shared);
    applyChanges(planInit(root, global));
    expect(json(".mcp.json").mcpServers.progressor).toEqual({ command: "progressor-mcp", args: [] });
    expect(json(".claude/settings.json").hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: "command", command: "progressor-mcp hook prompt || exit 0" }] }]);
  });

  it("gives this computer's entry the folder in its address, read back exactly, Windows paths too", () => {
    for (const folder of [String.raw`C:\Users\dev\My App`, "/home/dev/a&b?c=d#e"])
      expect(new URL(localUrl(shared, folder)).searchParams.get("root")).toBe(folder);
  });

  it("registers that entry for this folder on Linux and Windows, replacing the old cmd /c one", () => {
    const add = ["mcp", "add", "--scope", "local", "--transport", "http", "progressor", localUrl(shared, root)];
    expect(planLocal(root, shared, {})?.commands).toEqual([add]);
    expect(planLocal(root, sharedWindows, config(root, { type: "stdio", command: "cmd", args: ["/c", "progressor-mcp"] }))?.commands).toEqual([remove, add]);
    expect(planLocal(root, sharedWindows, config(root, { type: "http", url: localUrl(shared, root) }))).toBeUndefined();
    expect(planLocal(root, shared, config(root, { type: "http", url: localUrl(shared, "/elsewhere") }))?.commands).toEqual([remove, add]);
  });

  it("tells the Agent to offer the switch to a project still set up the old way", () => {
    const home = tempDir("progressor-home-");
    init(global);
    expect(hooksAdvice(root, home, shared)).toMatch(/switches it to the shared process/);
    expect(hooksAdvice(root, home, shared)).toMatch(/`progressor-mcp init`/);
    expect(hooksAdvice(root, home, global)).toBeUndefined(); // no shared process here: nothing to switch to
    init(shared);
    expect(hooksAdvice(root, home, shared)).toBeUndefined();
  });

  it("asks for init --no-server when Progressor's server isn't in .mcp.json", () => {
    const home = tempDir("progressor-home-");
    applyChanges(planInit(root, global, { server: false }));
    expect(hooksAdvice(root, home, shared)).toMatch(/`progressor-mcp init --no-server`/);
  });
});

describe("init --remove", () => {
  it("takes out only what init added and keeps the progress record", () => {
    write(".mcp.json", JSON.stringify({ mcpServers: { github: { command: "gh-mcp" } } }));
    write("CLAUDE.md", "# My project\n");
    write("AGENTS.md", "# Agents\n");
    init();
    applyChanges(planRemove(root));

    expect(json(".mcp.json")).toEqual({ mcpServers: { github: { command: "gh-mcp" } } });
    expect(existsSync(join(root, ".claude/settings.json"))).toBe(false);
    expect(read("CLAUDE.md")).toBe("# My project\n");
    expect(read("AGENTS.md")).toBe("# Agents\n");
    expect(read(".progressor/roadmap.md")).toBe("# Roadmap\n");
    expect(planRemove(root)).toEqual([]);
  });

  it("deletes files that held nothing but Progressor's entries", () => {
    init(npx);
    applyChanges(planRemove(root));
    for (const f of [".mcp.json", ".claude/settings.json", "CLAUDE.md", "AGENTS.md"]) expect(existsSync(join(root, f))).toBe(false);
  });
});

describe("the hooks check", () => {
  const hooksJson = JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-start" }] }],
      UserPromptSubmit: [{ hooks: [{ type: "command", command: "npx -y progressor-mcp@1.1.0 hook prompt" }] }],
      Stop: [{ hooks: [{ type: "command", command: "progressor-mcp hook stop" }] }],
      SessionEnd: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-end" }] }],
    },
  });

  it("says how to add the hooks when no settings file has them", () => {
    const home = tempDir("progressor-home-");
    expect(hooksAdvice(root, home, global)).toMatch(/progressor-mcp init --no-server/);
  });

  it("asks for the plain init when .mcp.json starts Progressor, and npx when that is how it runs", () => {
    const home = tempDir("progressor-home-");
    write(".mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "progressor-mcp" } } }));
    expect(hooksAdvice(root, home, global)).toMatch(/`progressor-mcp init`/);
    expect(hooksAdvice(root, home, npx)).toMatch(/`npx -y progressor-mcp init`/);
  });

  it("offers to set the hooks up again when they start through npx and Progressor is installed", () => {
    const home = tempDir("progressor-home-");
    write(".mcp.json", JSON.stringify({ mcpServers: { progressor: { command: "npx", args: ["-y", "progressor-mcp"] } } }));
    init(npx);
    const installed = launchFor({ viaNpx: true, platform: "linux", installed: true });
    expect(hooksAdvice(root, home, installed)).toMatch(/npx/);
    expect(hooksAdvice(root, home, installed)).toMatch(/`progressor-mcp init`/);
    expect(hooksAdvice(root, home, npx)).toBeUndefined(); // not installed: npx is the only way
    init(installed);
    expect(hooksAdvice(root, home, installed)).toBeUndefined();
  });

  it("is quiet when the project, its local settings or the user's settings have both hooks", () => {
    const home = tempDir("progressor-home-");
    for (const file of [".claude/settings.json", ".claude/settings.local.json"]) {
      const r = tempDir("progressor-init-");
      mkdirSync(join(r, ".claude"), { recursive: true });
      writeFileSync(join(r, file), hooksJson);
      expect(hooksAdvice(r, home, global)).toBeUndefined();
    }
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), hooksJson);
    expect(hooksAdvice(root, home, global)).toBeUndefined();
  });

  it("still speaks up when only one of the two hooks is there, or a settings file is broken", () => {
    const home = tempDir("progressor-home-");
    write(".claude/settings.json", JSON.stringify({ hooks: { SessionStart: JSON.parse(hooksJson).hooks.SessionStart } }));
    expect(hooksAdvice(root, home, global)).toBeDefined();
    write(".claude/settings.json", "{ not json");
    expect(hooksAdvice(root, home, global)).toMatch(/couldn't read .claude\/settings.json/);
  });

  it("asks for the Stop and SessionEnd hooks an older setup lacks, and setup adds just those", () => {
    const home = tempDir("progressor-home-");
    const old = JSON.parse(hooksJson);
    delete old.hooks.Stop;
    delete old.hooks.SessionEnd;
    write(".claude/settings.json", JSON.stringify(old));
    expect(hooksAdvice(root, home, global)).toMatch(/Stop and SessionEnd hooks are missing[\s\S]*init --no-server/);
    old.hooks.Stop = JSON.parse(hooksJson).hooks.Stop;
    write(".claude/settings.json", JSON.stringify(old));
    expect(hooksAdvice(root, home, global)).toMatch(/The SessionEnd hook is missing/);
    // the setup of what is missing writes the new hooks and leaves the old ones as they were
    const changes = planInit(root, global, { missing: { home, config: undefined } });
    applyChanges(changes);
    const hooks = json(".claude/settings.json").hooks;
    expect(hooks.SessionEnd).toEqual([{ hooks: [{ type: "command", command: "progressor-mcp hook session-end || exit 0" }] }]);
    expect(hooks.UserPromptSubmit).toEqual(old.hooks.UserPromptSubmit);
    expect(hooksAdvice(root, home, global)).toBeUndefined();
  });

  it("reads a settings file with comments and trailing commas, as Claude Code does", () => {
    const home = tempDir("progressor-home-");
    const withComments = [
      "{",
      "  // my hooks",
      '  "hooks": {',
      '    /* start */ "SessionStart": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook session-start" }] }],',
      '    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook prompt", }] }],',
      '    "Stop": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook stop" }] }],',
      '    "SessionEnd": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook session-end" }] }],',
      "  },",
      '  "note": "a // inside a string is not a comment",',
      "}",
    ].join("\n");
    write(".claude/settings.json", withComments);
    expect(hooksAdvice(root, home, global)).toBeUndefined();
  });
});

describe("a hook left behind after Progressor is gone", () => {
  it("is written to end quietly with success, and is still found and replaced by init and --remove", () => {
    init(shared);
    const command = json(".claude/settings.json").hooks.SessionStart[0].hooks[0].command as string;
    expect(command).toBe("progressor-mcp hook session-start || exit 0");
    // an older plain command hook is replaced by the quiet one
    write(".claude/settings.json", JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-start" }] }] } }));
    init(shared);
    expect(json(".claude/settings.json").hooks.SessionStart[0].hooks).toEqual([{ type: "command", command }]);
    applyChanges(planRemove(root));
    expect(existsSync(join(root, ".claude", "settings.json"))).toBe(false);
  });

  it("prints nothing and exits 0 when the program does not exist", () => {
    const r = spawnSync("definitely-not-installed-progressor hook session-start || exit 0", { shell: true, encoding: "utf8" });
    expect(r.status).toBe(0);
  });
});

describe("settings.json with comments", () => {
  const withComments = '{\n  // my settings\n  "theme": "dark", /* keep */\n  "hooks": {\n    // mine\n    "Stop": [{ "hooks": [{ "type": "command", "command": "echo mine" }] }],\n  },\n}\n';

  it("init adds the hooks and keeps every comment", () => {
    write(".claude/settings.json", withComments);
    init(shared);
    const text = read(".claude/settings.json");
    for (const c of ["// my settings", "/* keep */", "// mine"]) expect(text).toContain(c);
    const hooks = JSON.parse(stripJsonComments(text)).hooks;
    expect(hooks.Stop[0].hooks[0].command).toBe("echo mine");
    expect(hooks.SessionStart).toBeDefined();
    expect(hooks.UserPromptSubmit).toBeDefined();
  });

  it("--remove takes the hooks out, keeps the comments and the user's own hook, and deletes nothing else", () => {
    write(".claude/settings.json", withComments);
    init(shared);
    applyChanges(planRemove(root));
    const text = read(".claude/settings.json");
    for (const c of ["// my settings", "/* keep */", "// mine"]) expect(text).toContain(c);
    expect(JSON.parse(stripJsonComments(text))).toEqual({ theme: "dark", hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }] } });
    expect(planRemove(root).find((c) => c.file === ".claude/settings.json")).toBeUndefined();
  });

  it("--remove leaves the file with its comments when only comments remain", () => {
    write(".claude/settings.json", "{\n  // mine\n}\n");
    init(shared);
    applyChanges(planRemove(root));
    expect(read(".claude/settings.json")).toContain("// mine");
  });
});
