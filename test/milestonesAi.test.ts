// The AI plans and keeps the milestones itself: nudged once per chat to plan them, told the milestone
// it is working towards, and told when finishing a goal reaches one. Nothing needs the Developer.
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

let p: Project;
let today: Date;

beforeEach(() => {
  today = new Date("2026-11-01T12:00:00Z");
  p = new Project({ root: tempDir("progressor-milestones-ai-"), session: { id: "s", pid: process.pid }, now: () => today });
  p.addGoal("Login", [{ title: "Route" }]);
});

async function connect() {
  const server = createServer(p, { registryFile: join(tempDir("progressor-reg-"), "registry.json"), settingsFile: join(tempDir("progressor-settings-"), "settings.json") });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "t", version: "1" });
  await client.connect(b);
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
  };
}

const PLAN_THEM = /This project has no milestones yet/;

describe("the AI keeping milestones", () => {
  it("is nudged once per chat to plan milestones, and then told which one it is working towards", async () => {
    const call = await connect();
    expect((await call("get_status")).text).toMatch(PLAN_THEM);
    expect((await call("get_status")).text).not.toMatch(PLAN_THEM);
    const added = await call("save_milestone", { title: "Release", why: "Ship it", target: "2026-12-01", goals: ["login"] });
    expect(added.text).toContain("Added milestone m1 Release, planned for 2026-12-01, 0 of 1 goals built");
    expect((await call("get_status")).text).toContain("Milestone now: m1 Release");
  });

  it("needs a reason to change a milestone once its planning day is over", async () => {
    const call = await connect();
    await call("save_milestone", { title: "Release", target: "2026-12-01" });
    today = new Date("2026-11-05T12:00:00Z");
    const refused = await call("save_milestone", { milestone: "m1", target: "2026-12-10" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/say why it changed/);
    const changed = await call("save_milestone", { milestone: "m1", target: "2026-12-10", reason: "Holidays" });
    expect(changed.isError).toBe(false);
    expect(p.milestones()[0]!.changes).toEqual([{ on: "2026-11-05", what: "target 2026-12-01 to 2026-12-10", why: "Holidays" }]);
  });

  it("is told when finishing a goal reaches its milestone", async () => {
    const call = await connect();
    await call("save_milestone", { title: "Release", target: "2026-12-01", goals: ["login"] });
    await call("claim_goal", { goal: "login" });
    await call("update_tasks", { operations: [{ action: "complete", task: "t1" }] });
    const done = await call("complete_goal", {});
    expect(done.text).toMatch(/Milestone m1 Release is reached with this goal/);
  });
});
