// What connects to Progressor on another port than its own, and moving it (addresses.ts).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { moveAddresses, otherUses, portsIn, withPort } from "../src/addresses.js";
import { launchFor, planInit, applyChanges } from "../src/init.js";
import { tempDir } from "./tmp.js";

const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const mcp = (port: number, name = "progressor") => `{\n  // mine\n  "mcpServers": { "other": { "url": "http://localhost:8000/mcp" }, "${name}": { "type": "http", "url": "http://localhost:${port}/mcp?root=a" } }\n}\n`;

describe("the ports in a settings file", () => {
  it("are Progressor's only, never another server's on this computer", () => {
    expect(portsIn(mcp(4747))).toEqual([4747]);
    expect(portsIn(mcp(4747, "something"))).toEqual([]);
    expect(portsIn(`[mcp_servers.other]\nurl = "http://localhost:9000/mcp"\n\n[mcp_servers.progressor]\nurl = "http://localhost:4747/mcp?root=x"\n`)).toEqual([4747]);
    expect(portsIn(`[mcp_servers.progressor]\ncommand = "x"\n\n[mcp_servers.other]\nurl = "http://localhost:9000/mcp"\n`)).toEqual([]);
    expect(portsIn(`"url": "http://127.0.0.1:4747/hook/prompt"`)).toEqual([4747]);
    expect(portsIn(`"progressor": { "url": "http://example.com:4747/mcp" }`)).toEqual([]);
    expect(portsIn(`"progressor": { "url": "http://localhost:80/mcp" }`)).toEqual([]);
  });

  it("change with nothing else in the file", () => {
    expect(withPort(mcp(4747), 25000)).toBe(mcp(25000));
    expect(withPort(mcp(4747, "something"), 25000)).toBe(mcp(4747, "something"));
  });

  it("are found in what init writes", () => {
    const root = tempDir();
    applyChanges(planInit(root, launchFor({ viaNpx: false, platform: "linux", port: 4747 })));
    expect(otherUses({ projects: [{ name: "shop", root }] }, 25000).map((u) => u.port)).toEqual([4747, 4747]);
    expect(otherUses({ projects: [{ name: "shop", root }] }, 4747)).toEqual([]);
  });
});

describe("moving them", () => {
  const claudeJson = (home: string, root: string) =>
    put(join(home, ".claude.json"), JSON.stringify({ mcpServers: { progressor: { type: "http", url: "http://localhost:4747/mcp" } }, projects: { [root]: { mcpServers: { progressor: { type: "http", url: "http://localhost:4747/mcp?root=r" } } } } }));

  it("edits the files, and Claude Code's own entries through claude", async () => {
    const [root, home] = [tempDir(), tempDir()];
    put(join(root, ".mcp.json"), mcp(4747));
    put(join(home, ".cursor", "mcp.json"), mcp(4747));
    claudeJson(home, root);
    const before = readFileSync(join(home, ".claude.json"), "utf8");
    const ran: string[] = [];
    const result = await moveAddresses({ projects: [{ name: "shop", root }], home }, 25000, async (args, cwd) => (ran.push(`${cwd === root ? "root" : "home"}: ${args.join(" ")}`), true));
    expect(result).toEqual({ moved: 4, failed: [] });
    expect(readFileSync(join(root, ".mcp.json"), "utf8")).toBe(mcp(25000));
    expect(readFileSync(join(home, ".cursor", "mcp.json"), "utf8")).toBe(mcp(25000));
    expect(readFileSync(join(home, ".claude.json"), "utf8")).toBe(before);
    expect(ran).toEqual([
      "home: mcp remove --scope user progressor",
      "home: mcp add --scope user --transport http progressor http://localhost:25000/mcp",
      "root: mcp remove --scope local progressor",
      "root: mcp add --scope local --transport http progressor http://localhost:25000/mcp?root=r",
    ]);
  });

  it("puts Claude Code's old entry back when the new one can't be added", async () => {
    const [root, home] = [tempDir(), tempDir()];
    claudeJson(home, root);
    const ran: string[] = [];
    const result = await moveAddresses({ projects: [], home }, 25000, async (args) => (ran.push(args.join(" ")), !args.at(-1)!.includes("25000")));
    expect(result.moved).toBe(0);
    expect(result.failed).toHaveLength(2);
    expect(ran[2]).toBe("mcp add --scope user --transport http progressor http://localhost:4747/mcp");
  });
});
