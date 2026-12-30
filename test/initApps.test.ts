// init sets up the other AI apps that can reach an MCP server over HTTP (VS Code, Cursor, Windsurf,
// Codex) with the shared process's address, so they start no stdio forwarder (memory rule s11).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { applyChanges, appTargets, launchFor, pickTargets, planApp, planAppRemove, removeTomlTable, setTomlTable } from "../src/init.js";
import { tempDir } from "./tmp.js";

let root: string;
let home: string;
const shared = launchFor({ viaNpx: false, platform: "linux" });
const sharedWindows = launchFor({ viaNpx: false, platform: "win32" });
const notShared = launchFor({ viaNpx: false, platform: "linux", shared: false });

const dir = (path: string) => mkdirSync(path, { recursive: true });
const write = (path: string, text: string) => {
  dir(join(path, ".."));
  writeFileSync(path, text);
};
const read = (path: string) => readFileSync(path, "utf8");
const target = (app: string) => appTargets({ root, home }).find((t) => t.app === app)!;
const setUp = (app: string, launch = shared) => {
  const c = planApp(root, launch, target(app));
  if (c) applyChanges([c]);
  return c;
};

beforeEach(() => {
  root = tempDir("progressor-apps-");
  home = tempDir("progressor-apps-home-");
});

describe("finding the other apps", () => {
  it("finds none on a computer without them", () => {
    expect(appTargets({ root, home })).toEqual([]);
  });

  it("finds each app by its folder, in the project or the user's home", () => {
    dir(join(root, ".vscode"));
    dir(join(home, ".cursor"));
    dir(join(home, ".codeium", "windsurf"));
    dir(join(home, ".codex"));
    expect(appTargets({ root, home })).toEqual([
      { app: "vscode", name: "VS Code", path: join(root, ".vscode", "mcp.json"), scope: "project" },
      { app: "cursor", name: "Cursor", path: join(root, ".cursor", "mcp.json"), scope: "project" },
      { app: "windsurf", name: "Windsurf", path: join(home, ".codeium", "windsurf", "mcp_config.json"), scope: "user" },
      { app: "codex", name: "Codex", path: join(root, ".codex", "config.toml"), scope: "project" },
    ]);
  });

  it("finds Cursor and Codex from the project's own folder too", () => {
    dir(join(root, ".cursor"));
    dir(join(root, ".codex"));
    expect(appTargets({ root, home }).map((t) => t.app)).toEqual(["cursor", "codex"]);
  });
});

describe("the shared process's address for each app", () => {
  beforeEach(() => {
    dir(join(root, ".vscode"));
    dir(join(home, ".cursor"));
    dir(join(home, ".codeium", "windsurf"));
    dir(join(home, ".codex"));
  });

  it("VS Code: an http server under servers; VS Code tells it the open folder (MCP roots)", () => {
    write(join(root, ".vscode", "mcp.json"), JSON.stringify({ servers: { other: { type: "stdio", command: "x" } } }));
    expect(setUp("vscode")!.what).toMatch(/add.*VS Code.*shared background process/);
    expect(JSON.parse(read(join(root, ".vscode", "mcp.json")))).toEqual({
      servers: { other: { type: "stdio", command: "x" }, progressor: { type: "http", url: "http://localhost:23682/mcp" } },
    });
  });

  it("Cursor: the address with the project folder Cursor fills in, so the shared file works on every computer", () => {
    setUp("cursor", sharedWindows);
    expect(JSON.parse(read(join(root, ".cursor", "mcp.json")))).toEqual({
      mcpServers: { progressor: { url: "http://localhost:23682/mcp?root=${workspaceFolder}" } },
    });
  });

  it("Windsurf: serverUrl in the user's settings, keeping a project folder an older entry was given", () => {
    const file = join(home, ".codeium", "windsurf", "mcp_config.json");
    write(file, JSON.stringify({ mcpServers: { progressor: { command: "progressor-mcp", args: [], env: { PROGRESSOR_ROOT: "C:\\work\\my app" } } } }));
    expect(setUp("windsurf")!.what).toMatch(/update/);
    expect(JSON.parse(read(file))).toEqual({
      mcpServers: { progressor: { serverUrl: `http://localhost:23682/mcp?root=${encodeURIComponent("C:\\work\\my app")}` } },
    });
    write(file, "{}");
    setUp("windsurf");
    expect(JSON.parse(read(file))).toEqual({ mcpServers: { progressor: { serverUrl: "http://localhost:23682/mcp" } } });
  });

  it("Codex: a url table in the project's .codex/config.toml, with this folder", () => {
    setUp("codex");
    expect(read(join(root, ".codex", "config.toml"))).toBe(`[mcp_servers.progressor]\nurl = "http://localhost:23682/mcp?root=${encodeURIComponent(root)}"\n`);
  });

  it("Codex: replaces an older command table and keeps the rest of the file", () => {
    const file = join(root, ".codex", "config.toml");
    write(file, 'model = "o3"\n\n[mcp_servers.progressor]\ncommand = "progressor-mcp"\n\n[mcp_servers.progressor.env]\nPROGRESSOR_ROOT = "x"\n\n[mcp_servers.other]\ncommand = "other"\n');
    setUp("codex");
    expect(read(file)).toBe(
      `model = "o3"\n\n[mcp_servers.progressor]\nurl = "http://localhost:23682/mcp?root=${encodeURIComponent(root)}"\n\n[mcp_servers.other]\ncommand = "other"\n`,
    );
  });

  it("changes nothing the second time", () => {
    for (const app of ["vscode", "cursor", "windsurf", "codex"]) {
      expect(setUp(app)).toBeDefined();
      expect(setUp(app)).toBeUndefined();
    }
  });

  it("leaves the apps alone where there is no shared process", () => {
    for (const app of ["vscode", "cursor", "windsurf", "codex"]) expect(setUp(app, notShared)).toBeUndefined();
  });

  it("says plainly when an app's file can't be read, instead of overwriting it", () => {
    write(join(root, ".vscode", "mcp.json"), "{ // a comment\n \"servers\": {} }");
    expect(() => planApp(root, shared, target("vscode"))).toThrow(/mcp\.json/);
  });
});

describe("taking the apps out again", () => {
  beforeEach(() => {
    dir(join(root, ".vscode"));
    dir(join(home, ".cursor"));
    dir(join(home, ".codeium", "windsurf"));
    dir(join(home, ".codex"));
  });

  it("removes Progressor from the project's files and deletes a file left empty", () => {
    for (const app of ["vscode", "cursor", "codex"]) setUp(app);
    write(join(root, ".vscode", "mcp.json"), JSON.stringify({ servers: { other: { command: "x" }, progressor: { type: "http", url: "u" } } }));
    for (const app of ["vscode", "cursor", "codex"]) {
      const c = planAppRemove(target(app));
      expect(c).toBeDefined();
      applyChanges([c!]);
    }
    expect(JSON.parse(read(join(root, ".vscode", "mcp.json")))).toEqual({ servers: { other: { command: "x" } } });
    expect(() => read(join(root, ".cursor", "mcp.json"))).toThrow();
    expect(() => read(join(root, ".codex", "config.toml"))).toThrow();
  });

  it("leaves Windsurf's settings alone: they are for every project", () => {
    setUp("windsurf");
    expect(planAppRemove(target("windsurf"))).toBeUndefined();
  });

  it("has nothing to remove where it was never set up", () => {
    expect(planAppRemove(target("vscode"))).toBeUndefined();
    expect(planAppRemove(target("codex"))).toBeUndefined();
  });
});

describe("TOML tables", () => {
  it("adds a table at the end, with a blank line before it", () => {
    expect(setTomlTable('model = "o3"\n', "mcp_servers.progressor", 'url = "u"')).toBe('model = "o3"\n\n[mcp_servers.progressor]\nurl = "u"\n');
    expect(setTomlTable("", "mcp_servers.progressor", 'url = "u"')).toBe('[mcp_servers.progressor]\nurl = "u"\n');
  });

  it("keeps Windows line ends", () => {
    expect(setTomlTable('a = 1\r\n\r\n[mcp_servers.progressor]\r\ncommand = "x"\r\n', "mcp_servers.progressor", 'url = "u"')).toBe('a = 1\r\n\r\n[mcp_servers.progressor]\r\nurl = "u"\r\n');
  });

  it("removes a table with its own sub-tables only", () => {
    expect(removeTomlTable('a = 1\n\n[mcp_servers.progressor]\nurl = "u"\n[mcp_servers.progressor.env]\nX = "1"\n\n[mcp_servers.progressor_two]\nb = 2\n', "mcp_servers.progressor")).toBe(
      "a = 1\n\n[mcp_servers.progressor_two]\nb = 2\n",
    );
  });
});

describe("which apps a run sets up", () => {
  it("sets up the other apps found, unless only Claude Code or Claude Desktop is asked for", () => {
    expect(pickTargets([], []).apps).toBe(true);
    expect(pickTargets(["--all"], []).apps).toBe(true);
    expect(pickTargets(["--code"], []).apps).toBe(false);
    expect(pickTargets(["--desktop"], []).apps).toBe(false);
    expect(pickTargets(["--apps"], []).apps).toBe(true);
    expect(pickTargets(["--apps"], []).code).toBe(false);
  });
});
