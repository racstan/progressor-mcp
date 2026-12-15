import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";

import { settingsFileFor } from "../src/settings.js";
import { join } from "node:path";
import { tempDir, writeSettingsAllOn } from "./tmp.js";

const alive = new Set<number>();
const chat = (root: string, id: string, pid: number) => {
  alive.add(pid);
  return new Project({ root, session: { id, pid }, isAlive: (p) => alive.has(p) });
};

/** A plan with one Goal in each state, and the Goals done and dropped that the overview leaves out. */
function plan(root: string) {
  const other = chat(root, "other", 7001);
  other.addGoal("Held elsewhere", [{ title: "Busy work" }]);
  other.claimGoal("held-elsewhere");
  other.startTask("t1");

  const gone = chat(root, "gone", 7002);
  gone.addGoal("Paused one", [{ title: "First" }, { title: "Second" }]);
  gone.claimGoal("paused-one");
  gone.startTask("t1");
  gone.completeTask("t1");
  gone.startTask("t2");
  alive.delete(7002);

  const me = chat(root, "me", 7003);
  me.addGoal("Waiting on tests", [{ title: "Built" }]);
  me.claimGoal("waiting-on-tests");
  me.completeTask("t1");
  me.addHandTest("Try it");
  me.completeGoal();
  me.addGoal("Planned one", [{ title: "Do a thing" }, { title: "Then another" }]);
  me.addGoal("Finished", [{ title: "Quick" }]);
  me.claimGoal("finished");
  me.completeTask("t1");
  me.completeGoal();
  return me;
}

describe("the open Goals in get_status", () => {
  it("groups them by state with the next Task, and leaves out done Goals", () => {
    const me = plan(tempDir("progressor-open-"));
    const open = me.openGoals();
    expect(open.map((g) => [g.id, g.state, (g.current ?? g.next)?.id])).toEqual([
      ["held-elsewhere", "in progress elsewhere", "t1"],
      ["paused-one", "paused", "t2"],
      ["waiting-on-tests", "waiting on manual tests", undefined],
      ["planned-one", "planned", "t1"],
    ]);
  });

  it("is in get_status text and structured output while the chat holds no Goal, and not once it holds one", async () => {
    const root = tempDir("progressor-open-");
    plan(root);
    const mine = chat(root, "reader", 7004);
    const registry = join(tempDir("progressor-reg-"), "registry.json");
    writeSettingsAllOn(settingsFileFor(registry));
    const server = createServer(mine, { registryFile: registry, settingsFile: settingsFileFor(registry), claudeHome: tempDir("progressor-home-") });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const first = (await client.callTool({ name: "get_status", arguments: {} })) as unknown as { content: { text: string }[]; structuredContent: { held: unknown[]; open_goals?: { id: string; state: string; next_task?: { id: string }; current_task?: { id: string } }[] } };
    expect(first.structuredContent.held).toEqual([]);
    const ids = first.structuredContent.open_goals!.map((g) => g.id);
    expect(ids).toEqual(["held-elsewhere", "paused-one", "waiting-on-tests", "planned-one"]);
    expect(first.structuredContent.open_goals!.find((g) => g.id === "paused-one")!.current_task!.id).toBe("t2");
    expect(first.structuredContent.open_goals!.find((g) => g.id === "planned-one")!.next_task!.id).toBe("t1");
    const text = first.content[0]!.text;
    expect(text).toContain("- paused-one: Paused one (paused); paused at t2 Second");
    expect(text).toContain("- planned-one: Planned one (planned); next t1 Do a thing");
    expect(text).not.toContain("- finished:");
    await client.callTool({ name: "claim_goal", arguments: { goal: "planned-one" } });
    const held = (await client.callTool({ name: "get_status", arguments: {} })) as unknown as { structuredContent: { open_goals?: unknown } };
    expect(held.structuredContent.open_goals).toBeUndefined();
  });
});
