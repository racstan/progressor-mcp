// When a goal is finished, the AI is asked to draft milestones and risks if the project has none
// (or none left to work towards), so every project gets them without the Developer asking (s8).
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { upkeepAtFinish } from "../src/planUpkeep.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

describe("upkeepAtFinish", () => {
  it("asks for both when the project has neither", () => {
    const said = upkeepAtFinish({ milestones: 0, milestonesAhead: 0, risks: 0, risksOpen: 0 });
    expect(said).toMatch(/no milestones yet/);
    expect(said).toMatch(/no risks list yet/);
    expect(said).toMatch(/save_milestone/);
    expect(said).toMatch(/save_risk/);
  });

  it("asks for the next milestone when every milestone is reached or dropped", () => {
    const said = upkeepAtFinish({ milestones: 2, milestonesAhead: 0, risks: 1, risksOpen: 1 });
    expect(said).toMatch(/next milestone/i);
    expect(said).not.toMatch(/risk/);
  });

  it("asks to look for new risks when every risk is closed", () => {
    const said = upkeepAtFinish({ milestones: 1, milestonesAhead: 1, risks: 3, risksOpen: 0 });
    expect(said).toMatch(/every risk is closed/i);
    expect(said).not.toMatch(/milestone/);
  });

  it("says nothing when both are in use", () => {
    expect(upkeepAtFinish({ milestones: 1, milestonesAhead: 1, risks: 1, risksOpen: 1 })).toBe("");
  });
});

describe("complete_goal asks for milestones and risks", () => {
  let p: Project;
  beforeEach(() => {
    p = new Project({ root: tempDir("progressor-upkeep-"), session: { id: "s", pid: process.pid } });
    p.addGoal("Login", [{ title: "Route" }]);
    p.addGoal("Signup", [{ title: "Form" }]);
  });

  async function connect() {
    const server = createServer(p, { registryFile: join(tempDir("progressor-reg-"), "registry.json"), settingsFile: join(tempDir("progressor-settings-"), "settings.json") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "t", version: "1" });
    await client.connect(b);
    return async (name: string, args: Record<string, unknown> = {}) =>
      ((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content.map((c) => c.text).join("\n");
  }

  async function finishLogin() {
    const call = await connect();
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    return call("complete_goal");
  }

  it("asks in a project with none", async () => {
    const said = await finishLogin();
    expect(said).toMatch(/no milestones yet/);
    expect(said).toMatch(/no risks list yet/);
  });

  it("asks for the next milestone once the last one is reached", async () => {
    p.addRisk({ title: "Slow CI", likelihood: "low", impact: "low" });
    p.addMilestone({ title: "First", goals: ["login"] });
    const said = await finishLogin();
    expect(said).toMatch(/next milestone/i);
    expect(said).not.toMatch(/no risks list yet/);
  });

  it("stays quiet when milestones and risks are in use", async () => {
    p.addRisk({ title: "Slow CI", likelihood: "low", impact: "low" });
    p.addMilestone({ title: "First", goals: ["login", "signup"] });
    const said = await finishLogin();
    expect(said).not.toMatch(/no milestones yet|next milestone|no risks list yet|every risk is closed/i);
  });
});
