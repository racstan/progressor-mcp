// Rules by topic: tagged rules are named by topic instead of printed, hard and untagged rules stay in
// full, a subagent's brief has every rule, and with the switch off the output is as it was.
import { describe, expect, it } from "vitest";
import { addGlobalRule, globalFileFor, readGlobal, updateGlobalRule } from "../src/globalRules.js";
import { runHook } from "../src/hooks.js";
import { serverInstructions } from "../src/server.js";
import { connect } from "./taggedWork.test.js";

const ON = { taggedNotes: true, rulesByTopic: true };

async function withRules(features: Record<string, boolean>, tagged = true) {
  const c = await connect(features);
  const global = globalFileFor(c.registry);
  addGlobalRule(global, "Check the design collection", false, undefined, tagged ? ["design"] : []);
  addGlobalRule(global, "Never force-push", true, undefined, tagged ? ["release"] : []);
  await c.said("add_goal", { id: "login", title: "Login", claim: true, tasks: [{ title: "Route" }] });
  const add = (text: string, tags: string[], hard = false) => c.project.addStandingInstruction(text, hard, undefined, tagged ? tags : []);
  add("Write tests first", []);
  add("Tag only after asking", ["release"]);
  add("Greys only in Dark", ["design"]);
  add("Never publish", ["release"], true);
  const hook = (event: string) => runHook({ event, input: JSON.stringify({ cwd: c.project.root, session_id: "chat" }), env: { PROGRESSOR_REGISTRY: c.registry }, canRun: () => true });
  const everything = async () => ({
    status: await c.said("get_status", { full: true }),
    hook: hook("session-start"),
    instructions: serverInstructions(readGlobal(global), new Set(), features.rulesByTopic === true && features.taggedNotes === true),
    brief: await c.said("get_status", { for_helper: true }),
  });
  return { ...c, global, everything };
}

describe("rules by topic", () => {
  it("shows hard and untagged rules in full and one line naming the other topics", async () => {
    const c = await withRules(ON);
    const out = await c.everything();
    for (const text of [out.status, out.hook]) {
      expect(text).toContain("HARD RULE g2: Never force-push");
      expect(text).toContain("s1 Write tests first");
      expect(text).toContain("HARD RULE s4: Never publish");
      expect(text).not.toMatch(/design collection|Tag only after asking|Greys only/);
      expect(text).toContain("Rules by topic, not shown here: design (2), release (1). Open a topic with find_notes before that kind of work.");
    }
    expect(out.instructions).toContain("Never force-push");
    expect(out.instructions).not.toContain("design collection");
    expect(out.instructions).toContain("Rules by topic, not shown here: design (1).");
    for (const text of ["design collection", "Tag only after asking", "Greys only", "Write tests first"]) expect(out.brief).toContain(text);
  });

  it("opens a topic's rules with find_notes", async () => {
    const c = await withRules(ON);
    const found = await c.said("find_notes", { tags: ["release"] });
    expect(found).toContain("HARD RULE g2 [release]: Never force-push");
    expect(found).toContain("rule s2 [release]: Tag only after asking");
    expect(found).toContain("HARD RULE s4 [release]: Never publish");
    expect(found).not.toContain("Greys");
    expect(await c.said("find_notes")).toContain("- release (3)");
  });

  it("tags rules through save_standing_instruction, and hints at a close tag", async () => {
    const c = await withRules(ON);
    await c.said("save_standing_instruction", { id: "s1", tags: ["Testing"] });
    expect(c.project.roadmap().standingInstructions[0]!.tags).toEqual(["testing"]);
    expect(await c.said("save_standing_instruction", { text: "Changelog first", tags: ["releases"] })).toContain('New tag "releases" is close to "release"');
    await c.said("save_standing_instruction", { id: "g1", tags: [] });
    expect(readGlobal(c.global).rules[0]!.tags).toBeUndefined();
    updateGlobalRule(c.global, "g2", { text: "Never force push" });
    expect(readGlobal(c.global).rules[1]!.tags).toEqual(["release"]);
  });

  it.each([
    ["off", { taggedNotes: true }],
    ["on without Tagged notes", { rulesByTopic: true }],
  ])("leaves the output exactly as it was while %s", async (_name, features) => {
    const c = await withRules(features);
    const before = await c.everything();
    // the same rules with no tags at all: the output must not differ by a character
    for (const r of c.project.roadmap().standingInstructions) c.project.updateStandingInstruction(r.id!, { tags: [] });
    for (const r of readGlobal(c.global).rules) updateGlobalRule(c.global, r.id, { tags: [] });
    const after = await c.everything();
    const steady = (t: string) => t.replace(/^This project has no.*\n/gm, "").replace(/\d+ ?(s|m|h|ms)\b( ago)?/g, "").replace(/\d{4}-\d\d-\d\d[T \d:.Z]*/g, "").replace(/changed[^\n]*/gi, "");
    for (const key of ["status", "hook", "instructions", "brief"] as const) expect(steady(before[key]), key).toBe(steady(after[key]));
    expect(before.status).toContain("Greys only in Dark");
    expect(before.status).not.toContain("Rules by topic");
    const rule = (await c.tools()).find((t) => t.name === "save_standing_instruction")!;
    expect(JSON.stringify(rule.inputSchema)).not.toContain('"tags"');
  });
});
