import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_TOOLS, DEFAULT_OFF, FEATURES, featureOn, PRESETS, currentPreset, offTools, pagesOff, presetSwitches } from "../src/features.js";
import { Project } from "../src/project.js";
import { createServer, settingsWatchCount } from "../src/server.js";
import { SETTINGS_DEFAULTS, readSettings, writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

async function connect() {
  const file = join(tempDir("progressor-set-"), "settings.json");
  const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
  const server = createServer(project, { settingsFile: file, registryFile: join(tempDir("progressor-reg-"), "registry.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  const names = async () => (await client.listTools()).tools.map((t) => t.name);
  return { file, client, names };
}

describe("the feature list", () => {
  it("has a switch in the settings for every feature, all on by default except the six rarely used ones", () => {
    expect([...DEFAULT_OFF].sort()).toEqual(["handoffs", "hotfixes", "milestones", "readiness", "resources", "routines"]);
    for (const f of FEATURES) expect(SETTINGS_DEFAULTS.features[f.id]).toBe(!DEFAULT_OFF.includes(f.id));
    expect(Object.keys(SETTINGS_DEFAULTS.features).sort()).toEqual(FEATURES.map((f) => f.id).sort());
  });

  it("reads a missing switch as the feature's default, and a whole missing list as on", () => {
    expect(featureOn({}, "risks")).toBe(true);
    for (const id of DEFAULT_OFF) expect(featureOn({}, id), id).toBe(false);
    expect(featureOn({ hotfixes: true }, "hotfixes")).toBe(true);
    expect(featureOn(undefined, "hotfixes")).toBe(true);
    expect(offTools({}).has("add_hotfix")).toBe(true);
    expect(offTools({}).has("save_risk")).toBe(false);
  });

  it("keeps the Standard preset the same as the defaults", () => {
    expect(currentPreset({ ...SETTINGS_DEFAULTS.features })).toBe("standard");
    expect(presetSwitches("full").hotfixes).toBe(true);
  });

  it("never lets a core tool belong to a feature, and no tool belongs to two", () => {
    const all = FEATURES.flatMap((f) => f.tools);
    expect(new Set(all).size).toBe(all.length);
    for (const t of CORE_TOOLS) expect(all).not.toContain(t);
  });

  it("names the tools and pages of switched-off features only", () => {
    const allOn = Object.fromEntries(FEATURES.map((f) => [f.id, true]));
    expect([...offTools(allOn)]).toEqual([]);
    expect(offTools({ ...SETTINGS_DEFAULTS.features }).has("add_hotfix")).toBe(true);
    expect(offTools({ ...SETTINGS_DEFAULTS.features, risks: false }).has("save_risk")).toBe(true);
    expect(pagesOff({ ...SETTINGS_DEFAULTS.features, risks: false })).toContain("risks");
  });

  it("keeps a switch in the settings file, and an unknown value falls back to on", () => {
    const file = join(tempDir("progressor-set-"), "settings.json");
    writeSettings(file, "features", { risks: false });
    expect(readSettings(file).features.risks).toBe(false);
    expect(readSettings(file).features.calendar).toBe(true);
    expect(() => writeSettings(file, "features", { risks: "no" })).toThrow();
  });
});

describe("tools of switched-off features", () => {
  it("are listed by default, except those of the six features that start off", async () => {
    const { names } = await connect();
    const list = await names();
    for (const f of FEATURES) for (const t of f.tools) expect(list.includes(t), t).toBe(!DEFAULT_OFF.includes(f.id));
  });

  it("leave the tool list when switched off, and come back when switched on, while core tools stay", async () => {
    const { file, client, names } = await connect();
    writeSettings(file, "features", { risks: false, milestones: false });
    const list = await names();
    expect(list).not.toContain("save_risk");
    expect(list).not.toContain("save_milestone");
    for (const t of ["get_status", "claim_goal", "update_tasks", "add_goal"]) expect(list).toContain(t);
    writeSettings(file, "features", { risks: true });
    expect(await names()).toContain("save_risk");
    // a call to a tool that is off is refused in words, not run
    const r = (await client.callTool({ name: "save_milestone", arguments: {} }).catch((e: Error) => ({ isError: true, content: [{ type: "text", text: e.message }] }))) as { isError?: boolean };
    expect(r.isError).toBe(true);
  });

  it("make the tool list shorter", async () => {
    const { file, names } = await connect();
    const all = (await names()).length;
    writeSettings(file, "features", Object.fromEntries(FEATURES.map((f) => [f.id, false])));
    expect((await names()).length).toBeLessThan(all);
  });
});

describe("watching the settings file", () => {
  it("lets go of a chat once it closes, so the shared process does not keep every chat it ever had", async () => {
    const file = join(tempDir("progressor-set-"), "settings.json");
    const before = settingsWatchCount(file);
    const servers = [1, 2, 3].map(() =>
      createServer(new Project({ root: tempDir("progressor-"), session: { id: "s-w", pid: process.pid } }), { settingsFile: file, registryFile: join(tempDir("progressor-reg-"), "registry.json") }),
    );
    for (const s of servers) {
      const [a, b] = InMemoryTransport.createLinkedPair();
      await Promise.all([s.connect(b), new Client({ name: "t", version: "0" }).connect(a)]);
    }
    expect(settingsWatchCount(file)).toBe(before + 3);
    for (const s of servers) await s.close();
    expect(settingsWatchCount(file)).toBe(before);
  });
});

describe("a feature switched off", () => {
  it("is never suggested to the AI: no nudges about risks or milestones when they are off", async () => {
    const { file, client } = await connect();
    writeSettings(file, "features", { risks: false, milestones: false });
    const text = async (name: string, args: Record<string, unknown> = {}) =>
      ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
    await text("add_goal", { id: "g", title: "Login", claim: true, tasks: [{ title: "Route", estimate: "1h" }] });
    const status = await text("get_status");
    expect(status).not.toMatch(/save_risk|save_milestone|no risks list|no milestones/);
    await text("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    const done = await text("complete_goal");
    expect(done).not.toMatch(/save_risk|save_milestone|no risks list|no milestones|next milestone|every risk is closed/i);
  });
});

describe("presets", () => {
  it("Full is everything on, Standard is the default, and Lite leaves only the core tools", () => {
    expect(Object.values(presetSwitches("full")).every((v) => v === true)).toBe(true);
    expect(presetSwitches("standard")).toEqual(SETTINGS_DEFAULTS.features);
    expect(Object.values(presetSwitches("lite")).every((v) => v === false)).toBe(true);
    expect(offTools(presetSwitches("lite")).size).toBe(FEATURES.flatMap((f) => f.tools).length);
  });

  it("Standard sits between: some off, some on", () => {
    const on = Object.values(presetSwitches("standard"));
    expect(on).toContain(true);
    expect(on).toContain(false);
  });

  it("names the preset the switches match, and Custom after any single change", () => {
    expect(currentPreset(SETTINGS_DEFAULTS.features)).toBe("standard");
    expect(currentPreset({})).toBe("standard");
    for (const p of PRESETS) expect(currentPreset(presetSwitches(p.id))).toBe(p.id);
    expect(currentPreset({ ...presetSwitches("lite"), history: true })).toBe("custom");
    expect(currentPreset({ ...presetSwitches("standard"), risks: false })).toBe("custom");
  });

  it("saves a whole preset to the settings file in one go", () => {
    const file = join(tempDir("progressor-set-"), "settings.json");
    writeSettings(file, "features", presetSwitches("lite"));
    expect(currentPreset(readSettings(file).features)).toBe("lite");
  });
});
