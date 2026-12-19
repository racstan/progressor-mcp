// Every optional part of Progressor has a switch under Settings › Features (features.ts), and off means
// off: its AI tools leave the tool list, its pages hide, and the settings its background work and
// reminders follow read as off, while what is stored stays as it was so switching on brings it back.
// The guard tests fail when a new tool, page or settings section belongs to no feature and is not core.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_PAGES, CORE_SETTINGS, CORE_TOOLS, FEATURES, FEATURE_IDS, type FeatureId, offTools, pagesOff, presetSwitches } from "../src/features.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { SETTINGS_SECTIONS, readSettings, readStoredSettings, writeSettings } from "../src/settings.js";
import { PAGE_HASH } from "../src/ui/route.js";
import { tempDir } from "./tmp.js";

const allOn = Object.fromEntries(FEATURE_IDS.map((id) => [id, true])) as Record<FeatureId, boolean>;
const settingsFile = () => join(tempDir("progressor-set-"), "settings.json");

async function connect(file = settingsFile()) {
  const clock = { at: Date.now() };
  const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid }, now: () => new Date(clock.at) });
  const server = createServer(project, { settingsFile: file, registryFile: join(tempDir("progressor-reg-"), "registry.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const names = async () => (await client.listTools()).tools.map((t) => t.name);
  const text = async (name: string, args: Record<string, unknown> = {}) =>
    ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
  return { file, clock, names, text };
}

const valueAt = (settings: unknown, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], settings);
const offSettings = (f: (typeof FEATURES)[number]) => Object.entries((f as { off?: Record<string, unknown> }).off ?? {});

describe("every optional part has a switch (fails when a new one has none)", () => {
  it("every AI tool is either core or belongs to exactly one feature", async () => {
    const { names } = await connect();
    const owned = FEATURES.flatMap((f) => f.tools as readonly string[]);
    for (const tool of await names()) expect([...CORE_TOOLS, ...owned], `${tool} needs a feature in features.ts, or CORE_TOOLS`).toContain(tool);
  });

  it("every dashboard page is either core or belongs to a feature", () => {
    const owned = FEATURES.flatMap((f) => f.pages as readonly string[]);
    for (const page of ["goal", ...Object.keys(PAGE_HASH)]) expect([...CORE_PAGES, ...owned], `page ${page} needs a feature in features.ts, or CORE_PAGES`).toContain(page);
    for (const page of owned) expect(CORE_PAGES as readonly string[]).not.toContain(page);
  });

  it("every settings section is either core or switched off by a feature", () => {
    const owned = new Set(FEATURES.flatMap((f) => offSettings(f).map(([path]) => path.split(".")[0]!)));
    for (const section of SETTINGS_SECTIONS) expect(owned.has(section) || (CORE_SETTINGS as readonly string[]).includes(section), `settings "${section}" needs a feature that switches it off, or CORE_SETTINGS`).toBe(true);
  });

  it("each switch names real settings, with a value that means off", () => {
    const defaults = readSettings(settingsFile());
    for (const f of FEATURES)
      for (const [path, value] of offSettings(f)) {
        expect(valueAt(defaults, path), `${f.id}: ${path}`).not.toBeUndefined();
        expect(typeof valueAt(defaults, path)).toBe(typeof value);
      }
  });

  it("has these switches", () => {
    for (const id of ["sync", "notifications", "network", "checkup", "statistics", "alternatives", "routines", "ci", "cost", "archive", "updates", "dependencies", "autoTry"])
      expect(FEATURE_IDS).toContain(id);
  });
});

describe.each(FEATURES.map((f) => [f.id, f] as const))("%s switched off", (id, f) => {
  it("leaves out its tools and hides its pages", async () => {
    const { file, names } = await connect();
    writeSettings(file, "features", { ...allOn, [id]: false });
    const list = await names();
    for (const t of f.tools as readonly string[]) expect(list).not.toContain(t);
    expect(offTools({ ...allOn, [id]: false })).toEqual(new Set(f.tools));
    expect(pagesOff({ ...allOn, [id]: false })).toEqual([...f.pages]);
  });

  it("turns off the settings its background work and reminders follow, and keeps what is stored", () => {
    const file = settingsFile();
    writeSettings(file, "features", { ...allOn, [id]: false });
    const now = readSettings(file);
    for (const [path, value] of offSettings(f)) expect(valueAt(now, path), path).toEqual(value);
    const stored = readStoredSettings(file);
    for (const [path] of offSettings(f)) expect(valueAt(stored, path), path).toEqual(valueAt(readStoredSettings(settingsFile()), path));
    writeSettings(file, "features", { [id]: true });
    // on again, everything is as it was with the feature on: the stored values came back untouched
    for (const [path] of offSettings(f)) expect(valueAt(readSettings(file), path), path).toEqual(valueAt(stored, path));
    expect(readSettings(file).features[id]).toBe(true);
  });
});

describe("a section's own setting and its feature switch", () => {
  it("both must be on: an opt-in feature stays off until set up, even with its switch on", () => {
    const file = settingsFile();
    expect(readSettings(file).sync.enabled).toBe(false);
    writeSettings(file, "sync", { enabled: true, repo: "git@example.com:me/plans.git" });
    expect(readSettings(file).sync.enabled).toBe(true);
    writeSettings(file, "features", { sync: false });
    expect(readSettings(file).sync.enabled).toBe(false);
    expect(readStoredSettings(file).sync.enabled).toBe(true);
  });

  it("follows a project's own switch for that project only", () => {
    const file = settingsFile();
    const root = tempDir("progressor-");
    writeSettings(file, "features", { ci: false }, root);
    expect(readSettings(file, root).ci.enabled).toBe(false);
    expect(readSettings(file).ci.enabled).toBe(true);
  });
});

describe("reminders of switched-off features leave get_status", () => {
  async function withGoal(off: Partial<Record<FeatureId, boolean>>) {
    const c = await connect();
    writeSettings(c.file, "features", off);
    await c.text("add_goal", { id: "g", title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
    return c;
  }

  it("Alternatives: no hint to offer alternatives", async () => {
    expect(await (await withGoal({})).text("get_status", { full: true })).toMatch(/offer 2 to 4 alternatives/);
    expect(await (await withGoal({ alternatives: false })).text("get_status")).not.toMatch(/offer 2 to 4 alternatives/);
  });

  it("AI tries Manual tests: no list of overdue manual tests", async () => {
    const overdue = async (off: Partial<Record<FeatureId, boolean>>) => {
      const c = await withGoal(off);
      await c.text("save_hand_test", { text: "Open the login page" });
      c.clock.at += 10 * 86_400_000;
      return c.text("get_status");
    };
    expect(await overdue({})).toMatch(/untried for more than 3 days: g\/h1 "Open the login page"/);
    expect(await overdue({ autoTry: false })).not.toMatch(/untried for more than/);
  });

  it("Health check: no check-up line", async () => {
    const off = await withGoal({ checkup: false });
    expect(readSettings(off.file).checkup).toEqual({ autoRepair: false, onStatus: false });
    expect(await off.text("get_status")).not.toMatch(/Plan check-up|Health check:/);
  });
});

describe("presets", () => {
  it("Lite switches every feature off, new ones included, and Full every one on", () => {
    expect(Object.values(presetSwitches("lite")).every((v) => v === false)).toBe(true);
    expect(Object.keys(presetSwitches("lite")).sort()).toEqual([...FEATURE_IDS].sort());
    expect(Object.values(presetSwitches("full")).every((v) => v === true)).toBe(true);
  });

  it("Full, the default, keeps the everyday background work on", () => {
    const s = presetSwitches("full");
    for (const id of ["sync", "notifications", "checkup", "statistics", "archive", "updates", "autoTry"] as FeatureId[]) expect(s[id]).toBe(true);
  });
});
