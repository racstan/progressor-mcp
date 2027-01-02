// What kind of tool each one is, as MCP annotations, so apps can treat lookups, additions and removals
// differently (auto-allow a read, confirm a removal). server.ts adds them to every tool as it is
// registered; test/toolHygiene.test.ts fails when a tool is missing here or named here but gone.
//
// readOnlyHint: it changes nothing in the plan (get_status's own bookkeeping, such as marking messages
//   shown, doesn't count).
// destructiveHint: it can remove or overwrite something already written (drop, remove with an empty
//   text, replace a whole text or field, restore an older plan). Additions, state changes and moves are not.
// idempotentHint: calling it again with the same input changes nothing more.
// openWorldHint: false for all: every tool works on local plans only.
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

const read: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
const add: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const set: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const replace: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const remove: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

export const TOOL_ANNOTATIONS: Record<string, ToolAnnotations> = {
  get_status: read,
  get_item: read,
  find_notes: read,
  launch_readiness: read,
  add_goal: add,
  add_hotfix: add,
  add_tasks: add,
  add_small_fix: add,
  start_detour: add,
  reply_to_developer: add,
  handoff: add,
  resource: add,
  move_task: add,
  claim_goal: set,
  release_goal: set,
  complete_goal: add,
  move_goal: set,
  start_project: set,
  share_plan: set,
  set_task_state: add,
  update_goal: replace,
  update_task: replace,
  update_context: replace,
  drop_goal: replace,
  update_tasks: remove,
  end_detour: remove,
  plan_history: remove,
  restore_code: remove,
  // adds goals; a repeat adds nothing (goals already in the plan are skipped)
  import_plan: set,
  save_decision: remove,
  save_note: remove,
  save_risk: remove,
  save_milestone: remove,
  save_hand_test: remove,
  save_standing_instruction: remove,
  ask_developer: remove,
  attach_picture: remove,
  attach_report: remove,
};

/** A tool's config with its annotations added; one it sets itself wins. */
export function withAnnotations(name: string, config: unknown): unknown {
  const known = TOOL_ANNOTATIONS[name];
  if (!known) return config;
  const c = config as { annotations?: ToolAnnotations };
  return { ...c, annotations: { ...known, ...c.annotations } };
}
