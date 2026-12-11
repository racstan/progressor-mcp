// Sharing the plan with a team (sharing.ts): .progressor/.gitignore switches between private (a * line,
// the default) and shared, where each person's own folders still stay out of git. A teammate who gets
// the hooks without a plan is told how to start instead of hearing nothing.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { runHook } from "../src/hooks.js";
import { ATTACHMENTS_DIR, PICTURES_DIR, PRIVATE_GITIGNORE, PROGRESSOR_DIR, Project, TALK_DIR } from "../src/project.js";
import { COST_DIR } from "../src/cost.js";
import { HISTORY_DIR } from "../src/history.js";
import { BACKUPS_DIR } from "../src/planFormat.js";
import { createServer } from "../src/server.js";
import { PERSONAL_FOLDERS, gitignoreFor, noPlanText, sharingOf, setUpForProgressor } from "../src/sharing.js";
import { tempDir } from "./tmp.js";

let root: string;
const ignore = () => readFileSync(join(root, ".progressor/.gitignore"), "utf8");
const project = () => new Project({ root, session: { id: "s-a", pid: process.pid } });
const lines = (text: string) => text.split(/\r?\n/).map((l) => l.trim());

beforeEach(() => {
  root = tempDir("progressor-share-");
});

describe("which folders are each person's own", () => {
  it("are the talk, pictures, attachments, cost, history, check-up and backups folders", () => {
    expect(PERSONAL_FOLDERS.map((f) => f.dir).sort()).toEqual(["attachments", "backups", "checkup", "cost", "history", "pictures", "talk"]);
    for (const f of PERSONAL_FOLDERS) expect(f.why.length).toBeGreaterThan(10);
  });

  it("are named as the code that writes each folder names it", () => {
    const dirs = PERSONAL_FOLDERS.map((f) => f.dir);
    for (const d of [TALK_DIR, PICTURES_DIR, ATTACHMENTS_DIR, COST_DIR, HISTORY_DIR, BACKUPS_DIR]) expect(dirs).toContain(d);
    expect(PROGRESSOR_DIR).toBe(".progressor");
  });
});

describe("sharingOf", () => {
  it("is private with a * line, shared without one", () => {
    expect(sharingOf(PRIVATE_GITIGNORE)).toBe("private");
    expect(sharingOf("talk/\n")).toBe("shared");
    expect(sharingOf("# a comment with *\ntalk/\n")).toBe("shared");
  });

  it("is shared when there is no .gitignore: git then sees the whole plan", () => {
    expect(sharingOf(undefined)).toBe("shared");
  });
});

describe("gitignoreFor", () => {
  it("shared: no * line, every personal folder kept out, and temporary files", () => {
    const text = gitignoreFor("shared", PRIVATE_GITIGNORE);
    expect(sharingOf(text)).toBe("shared");
    for (const f of PERSONAL_FOLDERS) expect(lines(text)).toContain(`${f.dir}/`);
    expect(lines(text)).toContain("*.tmp");
    expect(text).toMatch(/team/i);
  });

  it("private: a * line, and the personal folders stay listed for when it is shared again", () => {
    const text = gitignoreFor("private", gitignoreFor("shared", undefined));
    expect(sharingOf(text)).toBe("private");
    expect(lines(text)).toContain("talk/");
  });

  it("keeps lines the team added of its own", () => {
    const mine = "# ours\nnotes-draft.md\n";
    expect(lines(gitignoreFor("shared", PRIVATE_GITIGNORE + mine))).toContain("notes-draft.md");
    expect(lines(gitignoreFor("private", gitignoreFor("shared", mine)))).toContain("notes-draft.md");
  });

  it("gives the same text when asked twice, so switching back and forth doesn't grow the file", () => {
    const once = gitignoreFor("shared", PRIVATE_GITIGNORE);
    expect(gitignoreFor("shared", once)).toBe(once);
    const back = gitignoreFor("private", once);
    expect(gitignoreFor("private", gitignoreFor("shared", back))).toBe(back);
  });
});

describe("Project.setSharing", () => {
  it("switches a new plan to shared and back to private", () => {
    const p = project();
    p.addGoal("Dark mode", [{ title: "Add the switch" }]);
    expect(p.sharing()).toBe("private");
    p.setSharing("shared");
    expect(p.sharing()).toBe("shared");
    expect(lines(ignore())).not.toContain("*");
    expect(lines(ignore())).toContain("history/");
    p.setSharing("private");
    expect(p.sharing()).toBe("private");
    expect(lines(ignore())).toContain("*");
  });

  it("keeps the personal folders out when one of them is first used after sharing", () => {
    const p = project();
    p.addGoal("Dark mode", [{ title: "Add the switch" }]);
    p.setSharing("shared");
    const before = ignore();
    p.sendMessage("dark-mode", "Hello");
    expect(ignore()).toBe(before);
  });

  it("starts no plan in a folder that has none", () => {
    expect(() => project().setSharing("shared")).toThrow(/no plan/i);
  });
});

async function connect(dir: string, features?: Record<string, boolean>) {
  const settingsFile = join(tempDir("progressor-set-"), "settings.json");
  if (features) writeFileSync(settingsFile, JSON.stringify({ features }));
  const p = new Project({ root: dir, session: { id: "s-a", pid: process.pid }, isAlive: (x) => x === process.pid });
  const server = createServer(p, { settingsFile, registryFile: join(tempDir("progressor-reg-"), "registry.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), error: r.isError === true };
  };
  return { client, call };
}

describe("the share_plan tool", () => {
  it("lets the AI share the plan and make it private again, saying what to do in git", async () => {
    project().addGoal("Dark mode", [{ title: "Add the switch" }]);
    const { call } = await connect(root);
    const shared = await call("share_plan", { shared: true });
    expect(shared.error).toBe(false);
    expect(project().sharing()).toBe("shared");
    expect(shared.text).toMatch(/git add/);
    const back = await call("share_plan", { shared: false });
    expect(project().sharing()).toBe("private");
    expect(back.text).toMatch(/git rm -r --cached/);
  });

  it("leaves the tool list when the feature is switched off", async () => {
    const { client } = await connect(root, { sharing: false });
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("share_plan");
  });
});

describe("a teammate with the hooks but no plan", () => {
  const sharedHooks = () => {
    mkdirSync(join(root, ".claude"), { recursive: true });
    writeFileSync(
      join(root, ".claude/settings.json"),
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "progressor-mcp hook session-start" }] }] } }),
    );
  };
  const start = () =>
    runHook({
      event: "session-start",
      input: JSON.stringify({ session_id: "abc", cwd: root, hook_event_name: "SessionStart", source: "startup" }),
      env: { PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "registry.json") },
      canRun: () => true,
    });

  it("knows a folder is set up for Progressor from its hooks or .mcp.json", () => {
    expect(setUpForProgressor(root)).toBe(false);
    sharedHooks();
    expect(setUpForProgressor(root)).toBe(true);
    const other = tempDir("progressor-share-");
    writeFileSync(join(other, ".mcp.json"), JSON.stringify({ mcpServers: { progressor: { command: "npx", args: ["-y", "progressor-mcp"] } } }));
    expect(setUpForProgressor(other)).toBe(true);
  });

  it("gets a friendly first-run message at session start instead of silence", () => {
    sharedHooks();
    const out = start();
    expect(out).toMatch(/^\[Progressor\]/);
    expect(out).toMatch(/no plan/i);
    expect(out).toMatch(/add_goal/);
    expect(out).toMatch(/share_plan/);
    expect(out).not.toMatch(/error|can't read/i);
  });

  it("hears nothing in a folder that isn't set up for Progressor (hooks installed for every project)", () => {
    expect(start()).toBe("");
  });

  it("hears nothing on each message, only once at the start", () => {
    sharedHooks();
    const out = runHook({
      event: "prompt",
      input: JSON.stringify({ session_id: "abc", cwd: root, hook_event_name: "UserPromptSubmit", prompt: "hi" }),
      env: { PROGRESSOR_REGISTRY: join(tempDir("progressor-reg-"), "registry.json") },
    });
    expect(out).toBe("");
  });

  it("is told the same by get_status, without errors", async () => {
    sharedHooks();
    const { call } = await connect(root);
    const status = await call("get_status");
    expect(status.error).toBe(false);
    expect(status.text).toMatch(/no plan/i);
  });

  it("says nothing of the kind once there is a plan", () => {
    project().addGoal("Dark mode", [{ title: "Add the switch" }]);
    expect(noPlanText(root)).toBeUndefined();
  });
});
