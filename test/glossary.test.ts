import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES } from "../src/features.js";
import { BUTTONS, COMMAND_TEXT, GLOSSARY, SETTING_TEXT, SLASH_TEXT, TERMS, TOOL_TEXT, glossaryEntries, searchGlossary } from "../src/glossary.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { SETTINGS_SECTIONS } from "../src/ui/settings/index.js";
import { PAGE_HASH, PAGE_TITLE } from "../src/ui/route.js";
import { GOAL_WORD, HAND_WORD, STEP_WORD } from "../src/ui/words.js";
import { tempDir, allFeaturesSettings } from "./tmp.js";

async function connect() {
  const project = new Project({ root: tempDir("progressor-"), session: { id: "s-a", pid: process.pid } });
  const server = createServer(project, { settingsFile: allFeaturesSettings(), registryFile: join(tempDir("progressor-reg-"), "registry.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  return client;
}

const ids = (kind: string) => GLOSSARY.filter((e) => e.kind === kind).map((e) => e.id);

describe("the glossary stays complete", () => {
  it("explains every dashboard page", () => {
    for (const page of Object.keys(PAGE_TITLE)) expect(ids("page"), `page ${page}`).toContain(`page:${page}`);
    expect(Object.keys(PAGE_HASH).length).toBeLessThanOrEqual(ids("page").length);
  });

  it("explains every Settings section and Settings page", () => {
    for (const s of SETTINGS_SECTIONS) expect(SETTING_TEXT[s.id], `settings section ${s.id} (${s.title})`).toBeTruthy();
    for (const g of ["look", "apps", "notifications", "network", "features", "insights", "goals", "estimates", "checks", "github", "manual-tests", "sync", "sharing", "history", "memory", "advanced", "about"]) expect(ids("settings"), g).toContain(`settings:${g}`);
  });

  it("explains every feature", () => {
    for (const f of FEATURES) expect(ids("feature"), f.id).toContain(`feature:${f.id}`);
  });

  it("explains every AI tool the server lists, and no tool that is gone", async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of names) expect(TOOL_TEXT[n], `tool ${n}`).toBeTruthy();
    for (const n of Object.keys(TOOL_TEXT)) expect(names, `${n} is in the glossary but is not a tool`).toContain(n);
  });

  it("explains every slash command the server lists", async () => {
    const client = await connect();
    const names = (await client.listPrompts()).prompts.map((p) => p.name);
    for (const n of names) expect(SLASH_TEXT[n], `slash command ${n}`).toBeTruthy();
    for (const n of Object.keys(SLASH_TEXT)) expect(names, `${n} is not a slash command`).toContain(n);
  });

  it("explains every command-line command named in cli.ts", () => {
    const source = readFileSync(join(__dirname, "../src/cli.ts"), "utf8");
    const found = new Set([...source.matchAll(/process\.argv\[2\] === "([a-z][a-z-]*)"/g)].map((m) => m[1]!));
    expect(found.size).toBeGreaterThan(5);
    for (const c of found) expect(COMMAND_TEXT[c], `command ${c}`).toBeTruthy();
    for (const c of Object.keys(COMMAND_TEXT)) expect(found.has(c), `${c} is not a command`).toBe(true);
  });

  it("explains every goal, step and hand-test word the dashboard shows", () => {
    for (const k of Object.keys(GOAL_WORD)) expect(ids("word"), `goal ${k}`).toContain(`goal:${k}`);
    for (const k of Object.keys(STEP_WORD)) expect(ids("word"), `step ${k}`).toContain(`step:${k}`);
    for (const k of Object.keys(HAND_WORD)) expect(ids("word"), `hand test ${k}`).toContain(`hand:${k}`);
  });

  it("gives every entry a name and a plain description, with no repeated id", () => {
    const seen = new Set<string>();
    for (const e of glossaryEntries()) {
      expect(seen.has(e.id), `duplicate ${e.id}`).toBe(false);
      seen.add(e.id);
      expect(e.name.trim(), e.id).not.toBe("");
      expect(e.text.trim().length, e.id).toBeGreaterThan(15);
    }
    expect(TERMS.length).toBeGreaterThan(8);
    expect(BUTTONS.length).toBeGreaterThan(4);
  });
});

describe("searching the glossary", () => {
  it("finds by name, by description and ignores case", () => {
    expect(searchGlossary("STUCK").some((e) => e.id === "page:stuck")).toBe(true);
    expect(searchGlossary("monthly limit").length).toBeGreaterThan(0);
    expect(searchGlossary("init").some((e) => e.id === "command:init")).toBe(true);
  });
  it("returns everything for an empty search and nothing for nonsense", () => {
    expect(searchGlossary("  ").length).toBe(glossaryEntries().length);
    expect(searchGlossary("zzqqxx")).toEqual([]);
  });
  it("finds every word of a multi-word search anywhere in an entry", () => {
    const hits = searchGlossary("side trip");
    expect(hits.length).toBeGreaterThan(0);
    for (const e of hits) expect(`${e.name} ${e.text}`.toLowerCase()).toMatch(/side[\s\S]*trip|trip[\s\S]*side/);
  });
});
