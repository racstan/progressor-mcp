# Tool index

Every tool Progressor gives your AI, by what it is for, in one line each. You never call these yourself: your AI does, and the dashboard shows what they changed. For every option of every tool, see the [Reference](reference.md#tools).

Words: the tools use the same words as the dashboard (Goal, Task, Detour, Project rule, manual test), but a few names keep older ones: `save_standing_instruction` saves a Project rule, `save_hand_test` a manual test, `launch_readiness` the Release checklist, and `for_helper` and `outcome` are subagent and Done when. A `save_` tool adds something when given no ID, and changes it (or removes it, with an empty text) when given one.

Tools of a feature that is switched off (Settings › Features) are not offered to your AI. Every feature starts on.

## Where things stand

| Tool | What it does |
| --- | --- |
| `get_status` | Where the work stands and the rules (in full when new or changed); `for_helper`: a subagent's rules. |
| `get_item` | Looks up a goal, task, note or decision by its `progressor://` link (`refs`: several). |
| `launch_readiness` | Keeps the Release checklist: what is left before a launch, for whom. |
| `plan_history` | The plan's last changes, or going back to before one. |
| `restore_code` | Takes the code back to a finished goal's restore point, or forward again; saves first. |
| `import_plan` | Shows, then adds, goals and tasks from Spec Kit, Taskmaster or a tasks.md ([how](import.md)). |

## Goals

| Tool | What it does |
| --- | --- |
| `add_goal` | Plans a new goal with its tasks; can claim it at once. |
| `add_hotfix` | Turns a bug report into an urgent goal at the top. |
| `update_goal` | Renames a goal or changes its Done when line, its estimate or what it waits on. |
| `move_goal` | Moves a goal before or after another. |
| `claim_goal` | Takes a goal to work on (reopens a finished one); `project` for another's. |
| `release_goal` | Lets go of a goal (paused), or hands it to another chat (`to`). |
| `start_project` | Starts a plan in a named folder that has none, from another folder. |
| `complete_goal` | Marks a goal finished; can add `hand_tests`, `check` (what to check) and claim `next`. |
| `drop_goal` | Cancels a goal, with a reason. |

## Tasks

| Tool | What it does |
| --- | --- |
| `add_tasks` | Adds tasks to a goal; can record finished work in the same call. |
| `add_small_fix` | Records a small one-off fix that belongs to no goal. |
| `update_tasks` | Starts, finishes or cancels tasks in one call, with manual tests and decisions; sets states. |
| `update_task` | Rewords a task or changes its files or estimate. |
| `set_task_state` | Marks a task with a subagent, waiting on you or someone else, checked or released. |
| `move_task` | Moves a task to another goal. |

## Detours

| Tool | What it does |
| --- | --- |
| `start_detour` | Says the AI is stepping off the current task, and why. |
| `end_detour` | Ends the Detour: back to the plan, or the plan changed. |

## Talking with you

| Tool | What it does |
| --- | --- |
| `ask_developer` | Asks you a question on the dashboard, with choices or alternatives. |
| `reply_to_developer` | Answers a message you wrote on the dashboard. |
| `save_hand_test` | Adds, rewords, removes or marks a manual test the AI tried itself. |
| `attach_picture` | Shows you a screenshot or short recording. |
| `attach_report` | Keeps a write-up on a task, from any chat in the project. |

## Notes, decisions and risks

| Tool | What it does |
| --- | --- |
| `save_note` | Notes something about a goal for later; resolves or rewords it. Also tagged notes (below). |
| `save_decision` | Records a choice made for a goal; rewords or removes it. |
| `save_risk` | Adds a risk to the project's risk list, or changes or closes one. |
| `save_milestone` | Adds a milestone above the goals, or changes or cancels one, keeping its first plan. |
| `share_plan` | Puts the plan in git for the team, or keeps it on this computer (the default). |

### Tagged notes (off until you switch it on in Settings › Features)

Points worth keeping that belong to no one goal, each under one or more tags. While the feature is off, the tool list is as it was and stored notes stay.

With it on, `save_note` also takes `tags`, which saves a project note (no goal needed), with the Developer's own `words` kept apart, one line about a new tag (`tag_descriptions`), or several `notes` at once. With a note's ID (`k3`) it changes the note, or removes it with an empty text. The reply names existing tags that a new one is close to (`button` / `buttons`).

| Tool | What it does |
| --- | --- |
| `find_notes` | Lists the tags, opens a tag's notes, or searches notes, decisions and rules of every goal. |

`find_notes` also searches finished and archived goals. A long answer is cut and says how many more there are (`skip`).

At the start of a chat, `get_status` and the session-start hook show one line of tags with counts, such as `Notes by tag: nifty (12), buttons (5)`, never the notes themselves.

## Rules and background

| Tool | What it does |
| --- | --- |
| `save_standing_instruction` | Saves a lasting Project rule you gave, or a Global rule for every project; changes or removes one. |
| `update_context` | Rewrites the Project context (or the one for every project). |

## Sharing work

| Tool | What it does |
| --- | --- |
| `resource` | Claims, releases or lists something only one can use at a time, such as a dev window. |
| `handoff` | Gathers the facts for a handoff, or saves the one the AI wrote. |

## What apps can tell about each tool

Besides its description, every tool carries the standard MCP hints, so an app can treat lookups and changes differently (for example, allow a lookup without asking and confirm a removal):

- **Read-only** (`readOnlyHint`): `get_status`, `get_item` and `launch_readiness` change nothing in the plan.
- **Can remove or overwrite** (`destructiveHint`): tools that drop something, remove it with an empty text, replace a whole text or field, or go back to an older plan, such as `drop_goal`, `update_context`, `update_tasks` (it can drop tasks), `end_detour` and `plan_history`. Tools that only add, move or change a state, such as `add_goal`, `add_tasks` and `start_detour`, are not.
- **Safe to repeat** (`idempotentHint`): calling it again with the same input changes nothing more, such as `claim_goal`, `update_task` and `move_goal`.
- **Outside world** (`openWorldHint`): no tool reaches outside the plans on this computer.

Every tool answers with text alone, with no structured copy beside it: some apps show the AI only the structured copy, which hid the rules, the warnings and your messages. A test fails when a new tool has no hints or sends a structured copy.

## Tools that were merged

Older versions had more tools. They still work in old history entries, but your AI now uses these:

| Old | Now |
| --- | --- |
| `start_task`, `complete_task`, `drop_task` | `update_tasks` with `action` `start`, `complete` or `drop` |
| `add_decision`, `update_decision` | `save_decision` |
| `add_note`, `update_note` | `save_note` |
| `add_risk`, `update_risk` | `save_risk` |
| `add_hand_test`, `update_hand_test` | `save_hand_test` |
| `add_standing_instruction`, `update_standing_instruction` | `save_standing_instruction` |
| `claim_resource`, `release_resource`, `list_resources` | `resource` with `action` `claim`, `release` or `list` |
| `get_rules` | `get_status` with `for_helper: true` |
| `add_person` | `set_task_state` with `person` and `role` |
