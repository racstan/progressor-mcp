# Reference

The details behind Progressor, for the technically curious and for AI agents. You don't need any of this to use it.

The dashboard, the guides, the AI's tools and the files all use the same terms (Goal, Task, Detour, Done when, Project rule, Manual test, Subagent), defined in the [glossary](../GLOSSARY.md). A few tool and field names keep an older word, and the dashboard shows a few statuses in plainer wording:

| On the dashboard or in the guides | In the tools and files |
| --- | --- |
| Done when | `outcome` |
| cancelled | dropped |
| with a subagent | `with a helper` (a Task state) |
| waiting on you | waiting on you (a Task state) |
| checked | checked (a Task state) |
| released | released (a Task state) |
| Your goals | Roadmap |
| a Project rule | a Standing Instruction (`save_standing_instruction`); a Global rule is the same with `global: true` |
| a rule marked Must | a hard Project rule (`hard: true`) |
| a manual test | a hand test (`save_hand_test`, `hand_tests`) |
| the Release checklist | `launch_readiness` |
| estimated, took | `estimate`, `time spent` (Task and Goal details) |
| at most 2 subagents at once | the subagent limit (`helpers at once` on a Project rule) |
| a chat working on a goal | a Session holding a Claim |
| Updated from *project* | a change from elsewhere (an `updated from` line) |

The [glossary](../GLOSSARY.md) defines each term.

## Slash commands

Progressor offers these as MCP prompts. Claude Code lists them in the `/` menu as `/progressor:status (MCP)` and so on (typing `/mcp__progressor__status` works too); other apps name them their own way. The text after a command is its argument, in plain words: some apps, Claude's among them, refuse links, `code` or other formatting there. For anything more, send the command on its own, and the AI asks in the chat.

| Command | What it does |
| --- | --- |
| `status` | A short summary of where things stand (with no Goal claimed, the Goals to pick from), then what waits for the Developer (manual tests, questions, messages), the milestone, any update or sync notice, and last the dashboard link and project folder. |
| `next` | Picks up where the plan left off: finishes an open Detour, carries on with the Task in progress or starts the next one, claiming a Goal first if needed; completes the Goal when every Task is done. |
| `plan [goal]` | The AI proposes a title, short ID, Done when and Tasks for the Goal described, and waits for an OK before adding it. |
| `review [goal ID]` | The AI checks a Goal's finished Tasks against the code and its Done when, says what is missing, and completes the Goal if nothing is. Without an ID, the claimed Goal. |
| `dashboard` | The link to this project's dashboard, opened in the app's browser pane where there is one. |
| `setup` | The AI runs `progressor-mcp init --yes --no-server` in the conversation's folder, for when Progressor is registered for every project. |

## Tools

The AI calls these; the server's instructions tell it when. For a short list by purpose, one line each, see the [Tool index](tools.md).

| Tool | What it does |
| --- | --- |
| `get_status` | Every Goal this Session holds, each with its current Task, open Detour, Tasks with a subagent (with their branch, folder and label when recorded), waiting on the Developer or checked (with their evidence), next Task, decisions and open notes; the subagent limit and the schedule, one short line each, when set; then the Project rules, the project folder and the dashboard link. In Claude Code, the first `get_status` of a Session says when the project has no Progressor hooks (in `.claude/settings.json`, `.claude/settings.local.json` or `~/.claude/settings.json`), with the `progressor-mcp init` command that adds them. The Project rules, Project context and ideas are printed in full only the first time in a Session (or when one changed, or with `full: true`, or when the hooks are missing); after that one line says they are unchanged. With no Goal claimed it lists only the Goals that are active, paused, waiting on the Developer's tests or planned, and counts the finished and cancelled ones (*Finished: 37 goals (not listed; get_item progressor://<goal> to look one up).*). When more than 8 goals wait on the Developer's tests, only the 4 oldest are listed, then a count of the rest. It also runs the Health check once per Session (`check: true` runs it again and lists every finding), adds the goals of due routines, gives the release facts for a held release goal, lists alternatives waiting for a pick, and says how far off past estimates were. See [New in this version](#new-in-this-version). With `for_helper: true` it gives only the rules and context for everything, then the Project rules, as a block to paste into a subagent agent's brief: hard rules first, then the others, the subagent limit if one is set, and a line telling the subagent not to edit `.progressor/`. |
| `get_item` | Looks up any item by its `progressor://` ref (the `progressor://` may be left off), with its file and line; `refs` (at most 10) looks up several, separated by a blank line, a bad one reporting its own error; a Task with its time against its estimate, a Goal with its estimate and expected finish. |
| `resource` | A named shared resource (`resource`, such as `dev-window`) that only one session or subagent can use at a time. `action: "claim"` with a `reason`, optional `label` (who it is for when not the Session itself, such as `helper: media run`), `task` and `minutes` (30 by default, at most 240); refused, naming the holder, since when and why, when someone else holds it, and claiming again as the same holder refreshes it. `action: "release"` with the same `label`; another holder's is refused unless `force: true`, only when the Developer says the holder is gone. `action: "list"`: who holds which resource, for how long and why (`get_status` shows the same). |
| `add_goal` | Without `claim` it answers with only the new Goal's ID, title, task count and estimate; with `claim: true` it ends with the brief status. Adds a Goal with an optional Task list, Done when, `estimate` and short ID; `claim: true` claims it at once; `done: true` records finished work. `waits_on` lists goals it waits on; `release: true` (or `bundles`) makes it a release goal; `repeat` (`1d`, `1w`, `2w`, `1mo`, `monday`) makes it come back. |
| `add_hotfix` | Adds a hotfix from a bug `report` (kept word for word; at most 8,000 characters) and an optional `title` (the report's first line otherwise): a Goal at the top of the Roadmap, after older hotfixes, with two Tasks, a test that shows the bug and the fix. `claim: true` claims it at once. See [Hotfixes](#hotfixes). |
| `update_goal` | Renames a Goal or changes its Done when or `estimate` (empty removes it), or the goals it `waits_on` (empty: none). `for_launch: true` marks it needed for the launch (`false` unmarks it), so Release checklist counts it. `check` replaces its *What to check* list (empty: none), finished goals too. |
| `launch_readiness` | Answers *are we ready to launch?*: a verdict line, which goals count, then what is left for the AI, for the Developer (tasks waiting on them, manual tests, open questions) and waiting on other people, and the serious risks nothing is reducing. It is the same summary as the dashboard's **Release checklist** page. It counts the first open release goal with the goals it bundles and the goals marked for launch; else the goals marked for launch; else every open goal. Open hotfixes always count. |
| `move_goal` | Moves a Goal before or after another. |
| `drop_goal` | Drops a Goal that is no longer wanted, with a reason. `stop_repeating: true` also stops the routine that made it. |
| `claim_goal` | Claims a Goal for this Session, which keeps any others it holds; a done Goal is reopened. |
| `release_goal` | Releases the Claim; the Goal is paused. With `to`, hands it over in the same call instead: to a running chat's Session ID (`get_status` lists the other chats in the project), which then holds it, or to `next`, which the next chat's `get_status` takes (paused if nobody takes it within the claim idle time, a day by default). |
| `complete_goal` | Marks the claimed Goal done, once every Task is done, released or dropped and no Detour is open. While the Developer still has manual tests to mark, it releases the Goal as built and waiting on their tests instead (see [Manual tests](#manual-test)). `unmarked_hand_tests_ok: true` finishes it now, only when the Developer says so. A finished release goal tells the AI to write a handoff, unless that setting is off. `hand_tests` (a list) are saved first, so the Goal lands waiting on them; `next` (a Goal ID) is claimed right after, and the reply ends with its brief status, or says why the claim failed (the completion stands). `check` (a list, 5 at most) is *What to check*: 2 or 3 plain things the Developer could look at or click to see the change, kept as `check:` lines under the goal in the Roadmap (older versions keep them as they are) and shown at the top of the finished goal and on its Board card. It is never required: `get_status` and the reply ask for it when it is missing, and `update_goal` adds it later. It is not a manual test, which the AI tries itself. |
| `add_tasks` | Appends Tasks (title, files, summary and `estimate`) to the claimed Goal. `done: true` records finished work, and `hand_test` adds the manual test about that Task in the same call, so a small change takes one call. |
| `add_small_fix` | Records a small one-off fix that belongs to no Goal (`title`, `summary`, `code`, optional `hand_test`) as a finished task of the project's standing **Small fixes** goal, made the first time. Nothing is claimed; the Goals the Session holds are untouched. The goal stays finished, or waits on the Developer while a fix has a manual test to do. |
| `set_task_state` | Sets a Task's state: `with a helper` (shown as *with a subagent*), waiting on you, waiting on someone, checked, released (or pending, in progress, done). *Waiting on someone* is for a person other than the Developer: give `person` (a name, or an ID such as `p2`; someone new is added to `.progressor/people.md`) and `need` (what they need to do); it is shown apart from what waits on the Developer. `update_tasks` takes the same. Setting one Task too many with a subagent still works, with a warning naming the subagent limit. With `with a helper` it takes optional `helper_branch`, `helper_folder` (the worktree path) and `helper_label`; with `checked` an optional `evidence` (one short line, such as "715 passed, live send OK"). Giving either with any other state is refused. With `person`, `role` (such as *payments lawyer*) sets what they are to the project; an empty role removes it. |
| `update_task` | Changes a Task's title, summary, files or `estimate` (empty removes it). |
| `save_milestone` | Without `milestone`: adds a milestone to the project's roadmap above its goals (`.progressor/milestones.md`): a `title`, and optionally `why` it matters, a `target` date (YYYY-MM-DD) and the `goals` under it (a goal belongs to one milestone at most). The milestone keeps its target and goals as first planned on the day it was added. With `milestone` (its ID, such as `m2`): changes any of those, or cancels it (`status: dropped`); on its planning day the first plan changes with it, after that a change to its target, goals or status is recorded with `reason`, which is then needed. `get_status` nudges the AI once per chat to plan milestones while a project has none, and otherwise names the milestone being worked towards and how far it has drifted; `complete_goal` says when the goal finished reaches its milestone. |
| `save_risk` | Without `risk`: adds a risk to the project's risks list (`.progressor/risks.md`): a `title`, `likelihood` and `impact` (low, medium or high), and optionally what would reduce it (`mitigation`), its `owner`, the `goals` whose work reduces it and its `status` (open, reduced or closed). With `risk` (its ID, such as `r2`): changes any of those; an empty `mitigation` or `owner` removes it, and `goals` replaces the linked goals. The AI adds the ones it notices without being asked: `get_status` nudges it once per chat while a project has none, names serious risks (likelihood times impact 6 or more) that no open goal is reducing, and `complete_goal` asks it to update the open risks linked to the goal it finished. |
| `update_tasks` | Starts (one Task of a Goal in progress at a time), completes (with `code`, `summary`, `commits` found from git when left out, and `tests`, the test run behind it) or drops (with `reason`) one or several Tasks. With one operation it answers in a short line (*Started t2 …*, *Done: t2 …* with how long it took against the estimate, *Dropped t2 …*); completing a finished Task again only adds its files and summary and says so. Changes several Tasks in one call: a list of `operations`, each `{task, action, goal?}` with `action` `start`, `complete` (with optional `code` and `summary`), `state` (with `state`, and the same `helper_branch`, `helper_folder`, `helper_label` or `evidence` as set_task_state), `drop` (with `reason`) or `estimate` (with `estimate`); `estimate` can also go with any other action. A `complete` operation also takes `hand_tests` (each saved as `save_hand_test` would, about that Task; a text may start with `[high]`, `[low]` and/or `[now]` to rank or highlight it, and `complete_goal` takes the same) and `decisions` (each saved as `save_decision` would); `add_tasks` takes both too. Applied in order, all or nothing, with one write per Goal, and answers with one line, plus the time taken by completed Tasks and the subagent limit's warning when it applies. |
| `move_task` | Moves a Task to another Goal (`to_goal`, optionally `before` or `after` one of its Tasks). It keeps its title, summary, files and state and gets a new ID there, with a `moved from` line; the old Task stays, dropped with the reason `Moved to the goal "<title>" (<ref>)`. |
| `start_detour` | Declares a Detour, with a Reason, branching from the current Task. |
| `end_detour` | Ends the open Detour: merge back, return (optionally adding Tasks) or recalibrate (replacing the remaining Tasks). |
| `attach_picture` | Shows the Developer a screenshot or short screen recording on the dashboard: `path` (absolute, or from the project folder) and a `caption`, optionally the `task` or `hand_test` it is about; or `remove` a picture by its ID. The file is copied into `.progressor/pictures/`, which is kept out of git. Needs a claimed Goal; takes no `project`. |
| `attach_report` | Keeps a write-up (a test run, a review) on a task: `task`, a short `title`, and `text` (markdown) or `path` (a `.md` or `.txt` file, absolute, from the project folder, or from this chat's own worktree), up to 200 KB; or `remove` a report by its ID (`r2`). Works from any chat in the project, even a subagent chat that holds no goal: then `goal` is needed. Stored in `.progressor/reports/<goal>/r1.md`, `r2.md`, ... with a small header (title, task, written time and chat), under the plan's own git rule. `get_item` on the task lists its reports, and `get_item progressor://<goal>/r2` gives one in full. |
| `save_decision` | Without `id`: records a decision made for the claimed Goal, linked to the Task in progress if there is one (a `task:` line under it; `update_tasks` links a completed Task's `decisions` to that Task, and `add_tasks` to the one Task it adds). With `id` (such as `c2`): rewords it, or removes it when the text is empty. |
| `save_note` | Without `id`: adds a note to any Goal that is not dropped, claimed or not. With `id` (such as `n2`): resolves (`resolved: true`), reopens (`false`) or rewords it, or removes it when the text is empty. |
| `save_hand_test` | Without `id`: adds a manual test (something only the Developer can try by hand) to the claimed Goal (`text`, optionally the `task` it is about); the Developer marks it on the dashboard. With `id` (such as `h2`): rewords it, changes or removes its `task` link (empty string), or removes it when the text is empty; the Developer's mark stays. `priority` (`high`, `normal` (the default) or `low`) and `try_now` (highlight it for the Developer to try now; `false` removes it) can go with a new test or with `id` alone, on any Goal. Takes no `project`. |
| `ask_developer` | Asks the Developer a `question` on the dashboard with 2 to 4 `choices` (optionally the `task` it is about); or `withdraw` an open question by its ID. The answer comes back at a later call and is kept as a decision. Instead of `choices`, `alternatives` (2 to 4, each a `title`, an `about` line and a `picture` ID) with `recommended` (1-based) and `wait` (such as `10m`; the setting otherwise) offer ways to go: nothing waits on the Developer, the AI goes ahead with its pick when the wait is over, and a later pick comes as news. Takes no `project`. |
| `reply_to_developer` | Answers one of the Developer's dashboard messages (`message` ID, `reply`); `whole_project: true` for a message to the whole project, which needs no Goal. Takes no `project`. |
| `save_standing_instruction` | Without `id`: saves a lasting rule from the Developer; `hard: true` marks one that must never be broken; `helpers_at_once: 2` makes it the rule that holds the subagent limit; `global: true` saves it as a Global rule instead: every project and anywhere Progressor runs on this computer ("in all my projects…"). With `id` (`s2`, or `g1` for a Global rule): changes its text, its `hard` flag and/or the subagent limit it holds (`helpers_at_once`, 0 removes it), or removes it when the text is empty. |
| `update_context` | Replaces the project's Project context (at most 4000 characters), or clears it with an empty text. With `global: true` and `part` (`"computer"` for About this computer, `"me"` for About me and how I work), that part of the context for everything instead, only when the Developer asks. |
| `plan_history` | The plan's last changes, newest first (`list`, 10 unless set), or `restore` a change's ID to go back to before it. Going back is itself a change that can be undone. |
| `restore_code` | Takes the project's code back to a finished goal's restore point (`to`: its ID), or forward again (`to`: a `progressor/before-restore-…` branch). Without `go: true` it only says what would happen; with no `to` it lists the points. |
| `import_plan` | Adds goals and tasks from Spec Kit (`specs/`), Taskmaster (`.taskmaster/tasks/tasks.json`) or a `tasks.md` checklist (`from`: the file or folder; found by itself when left out). Without `go: true` it only shows what would be added; goals already in the plan are skipped. See [Importing a plan](import.md). |
| `handoff` | Without `text`: the facts for a handoff of a range (`since` a date or commit, `until` a date, or exactly `commits`; since the last handoff by default). With `text` and `title`: saves the handoff the AI wrote in `.progressor/handoffs/`. |

### New in this version

**Feature switches.** `src/features.ts` lists every optional feature with the AI tools and dashboard pages it owns and, in `off`, the settings (`"section.key"`) its background work and reminders follow. `readSettings` reads those as their off value while the feature's switch (`features.<id>`) is false, so every job and reminder that follows its own setting stops without its own check; `readStoredSettings` gives the values as kept, for the Settings page. `test/featureSwitches.test.ts` fails when a tool, page or settings section belongs to no feature and is not in `CORE_TOOLS`, `CORE_PAGES` or `CORE_SETTINGS`.

**Settings.** Every feature has a section in `~/.progressor/settings.json` (or the file `PROGRESSOR_SETTINGS` names), beside the project list; a project can override a section. The dashboard's Settings page (`#/settings`) shows them all, grouped by `group` in `src/ui/settings/groups.ts`, each with **Reset this section**, and **Reset all settings to defaults**. The file carries `settingsVersion`. Every feature starts on except the two marked `startsOff` in `src/features.ts` and, on a computer new to Progressor, those marked `startsOffWhenNew` (`src/newComputer.ts` keeps a `new-computer` note beside the project list, so a computer that had Progressor before keeps them on), and Estimates' learning from past Tasks starts off. `GET /api/settings?project=<id>`, `POST /api/settings` (`{section, values, project?}`) and `POST /api/settings/reset` (`{section?, project?}`), with the `settings` header.

| Section | Values (defaults) |
| --- | --- |
| `history` | `enabled` (true), `keepDays` (30), `maxEntries` (500), `maxMB` (20) |
| `evidence` | `record` (true), `warnUncommitted` (true) |
| `estimates` | `learn` (true), `window` (20 finished tasks) |
| `checkup` | `onStatus` (true), `autoRepair` (true) |
| `release` | `files` (`package.json`, `server.json`), `changelog` (`CHANGELOG.md`) |
| `dependencies` | `warnOnClaim` (true) |
| `routines` | `enabled` (true), `createFromDashboard` (true) |
| `ntfy` | `enabled` (false), `server` (`https://ntfy.sh`), `topic`, `token` (never shown back), `events` (`question`, `handTest`, `goalFinished`, `hotfix`, `alternatives`, all true), `includeTitles` (true) |
| `alternatives` | `wait` (`0m`), `offer` (`big choices`; or `off`, `always`) |
| `handoffs` | `afterRelease` (true), `keep` (50) |

**History.** Each tool call that changes the plan, and each change on the dashboard, is one entry in `.progressor/history/` (kept on this computer), with what each file was before. `plan_history` and the History page list them; going back restores the files as they were before that entry. `GET /api/projects/<id>/history`, `GET …/history/<entry>`, `POST …/history/<entry>/restore` (`history` header).

**Restore points.** `complete_goal` keeps the commit the code is at as the goal's restore point (`restore point:` on the goal). Going back first saves everything, unsaved changes and new files too (not ignored ones), as a commit on a new branch `progressor/before-restore-<date>-<time>`, using a separate index, then adds a commit on top that makes the project folder as it was; `.progressor/` stays as it is now. Nothing is deleted, rewritten or force-pushed, and coming forward is the same with the saved branch. A project not in git gets a "Start keeping history" button (`git init`, a starter `.gitignore` when there is none, and a first commit). `GET /api/projects/<id>/restore[?to=…]`, `POST …/restore` `{to}` and `POST …/restore/history` (`restore` header). Its switch is Restore points under Settings › Features.

**Task evidence.** When a task is finished, Progressor asks git (read only, with short timeouts) for the commits since the task started that touch its files, the branch, and whether its files have changes not committed, and writes them on the Task (`commits`, `branch`, `tests`, `uncommitted`). Reopening the task clears them. Without git nothing is written and nothing fails.

**Pull requests and CI checks.** The dashboard matches the newest commit (and branch, unless it is `main`, `master`, `trunk` or `develop`) of the 30 most recently finished tasks to pull requests, and reads their CI checks, from every GitHub or Gitea remote in `git remote -v`. GitHub is asked through the `gh` command and its own login (`gh api repos/<owner>/<repo>/commits/<sha>/pulls`, `…/pulls?head=`, `…/commits/<sha>/check-runs` and `…/status`); any other host except GitLab, Bitbucket, Azure DevOps and sourcehut is taken to be Gitea and asked through `/api/v1/repos/<owner>/<repo>/commits/<sha>/pull`, `…/pulls` and `…/commits/<sha>/status`, with the token in the `GITEA_TOKEN` environment variable when it is set (sent only to that host, never saved or shown). Checks come to *passed*, *failed* (any failure) or *running*; a cancelled or skipped run counts for nothing. A task's checks are its open pull requests', else its commit's own, else any pull request's; a goal's are those of its most recently finished task that has some. The answers are kept per project in `~/.progressor/ci/<hash>.json` (beside the project list, never in `.progressor/`): an entry is asked again after 5 minutes, or 6 hours once its pull requests are all merged or closed and nothing runs, at most 15 per refresh. A dashboard request answers from that file at once and starts a background refresh when one is due, and a `ci` event tells open pages when it found something new. No remote, no `gh`, not logged in or no network: nothing is shown and nothing fails. An open goal whose latest checks failed shows in Inbox on Home as *Checks failed on its latest work*. `GET /api/projects/<id>/goals/<goal>/ci` gives `{prs, checks?, steps: {<task>: {prs, checks?}}}`; `/api/overview` adds `failedChecks` to each project.

**Estimates that learn.** Over the last `window` finished tasks with an estimate and a time, Progressor works out how far off the estimates were (from 5 such tasks on), scales the schedule's finish times by it, and tells the AI in one line.

**Health check.** Finds mixed line endings, temp files left by a save that did not finish, Claims of Sessions that have ended, finished tasks of open goals with no record of their work (one line per goal, after the findings that need action; small fixes are asked about for a week only), open tasks where one commit since the task was added changed most of their files (which make up at least a quarter of that commit) and is not recorded on another task (the work has probably landed; the AI is asked to close them), goals and Plan Files that don't match, missing pictures and files that can't be read. Safe repairs are made when `autoRepair` is on, each undoable. The last result is kept in `.progressor/checkup/last.json` (on this computer). `GET`/`POST /api/projects/<id>/checkup` (`checkup` header).

**Manual tests backlog.** `GET /api/projects/<id>/backlog` lists the goals with untried manual tests, oldest first. `POST /api/projects/<id>/backlog/close` (`mark` header) with `{goals?: string[], olderThanDays?: number}` marks them won't test; with neither field nothing is closed.

**Release goals.** `add_goal` with `release: true` writes `release: <version>` and one `bundles: <goal>` line per finished goal no earlier release goal bundles (or the `bundles` given). The version is the next minor one from `package.json`, or the next patch when only hotfixes are bundled. The answer, and `get_status` while the goal is held, give the release facts: each bundled goal with its Done when, tasks and decisions, the commits since the tag `v<version>`, the latest changelog entry as a style sample, and what to write where.

**Goals that wait.** `waits_on` takes goal IDs here or `<project>/<goal>` in another project. A loop is refused. The schedule starts a waiting goal after the ones it waits on; `claim_goal` reminds the AI when one is not finished (`dependencies.warnOnClaim`).

**Routines.** A `## Routines` section in `roadmap.md` holds each routine (see [the format](markdown-format.md#routines)). When one is due and the goal it made last is finished or dropped, `get_status` (and the dashboard's timer, about once a minute, when `createFromDashboard` is on) adds a fresh goal from it, each in its own undoable change under the plan's lock, and moves its next time on in the same write. Missed turns are skipped. `GET /api/projects/<id>/routines`, `POST …/routines/<routine>/pause|resume|stop` (`routines` header).

**Phone notifications.** With `ntfy.enabled` and a topic, the dashboard sends a push to `<server>/<topic>` for each new event of the kinds turned on, shortly after the plan changes; `includeTitles: false` leaves goal titles out. `POST /api/settings/ntfy/test` sends a test message, and `POST /api/settings/ntfy/new-topic` makes a new private topic (`progressor-` and 16 hex digits) and answers like `GET /api/settings`. A topic you set yourself must be 3 to 64 letters, digits, `-` or `_`.

**Alternatives.** See `ask_developer` above. The dashboard shows them as cards on the goal page; `POST /api/projects/<id>/goals/<goal>/questions/<q>/more` asks the AI for other options (`talk` header).

**Calendar.** `GET /api/projects/<id>/calendar` gives `{now, events}`: every dated thing in the plan (tasks finished, goals added and finished, releases, hotfixes, manual tests marked, handoffs) and, ahead of now, the schedule's next tasks, each open goal's expected finish and the next turns of each routine (up to 120 days). Each event has `id`, `kind`, `title`, `start`, an optional `end`, and the `goal` it belongs to.

**Handoffs.** Saved as `.progressor/handoffs/<date>-<title>.md`, which follows the plan's own git rule; only the newest `keep` are kept. `GET /api/projects/<id>/handoffs`, `GET …/handoffs/<file>`, and `POST …/handoffs/request` (`{since?, until?}` as dates, or `{last}` commits; `handoffs` header) asks the AI for one with a message to the whole project.

### Locks on shared resources

Some things only one session or subagent can use at a time: a dev window that lets only one instance run, the desktop shell, a port. Without a lock, a second subagent's run can quit silently and report a pass that tested nothing. The AI claims it with `resource` before it (or a subagent) starts such a thing, and releases it there when the work ends. Subagents usually run inside the same Session as the AI or cannot call Progressor at all, so the tools and the server's instructions tell the AI to claim on a subagent's behalf before it starts the subagent (with a `label`, such as `helper: media run`) and release when it hands back.

- **Who holds a lock.** The Session that claimed it, plus the optional `label`. Two holders in one Session (the AI and a subagent, or two subagents) are different holders: the second is refused too, and refreshing or releasing needs the same `label`. Names ignore case and spacing (`Dev Window` is `dev-window`).
- **Refused.** A claim on a resource someone holds is refused with who holds it, since when, why, the Task if one was given, and how long until it frees itself; the text tells the AI to do other work and try again later. Nothing waits: no tool blocks.
- **When it is free.** A lock counts as held only while both are true: its time has not run out (`minutes` from the last claim; 30 minutes unless given, at most 4 hours; claiming again as the same holder refreshes it and keeps the first start time), and its Session may still be running (the same test as a Goal's Claim: the process is alive and has not been reused by another Session). A Session that ends releases its locks. Anything else is free and is ignored and replaced on the next claim.
- **Where they are kept.** In one small JSON file in the system's temp folder named after the project folder (`progressor-<hash>.resources.json`, beside the plan hold), written whole and renamed into place while the tool holds the plan. Not in `.progressor/`: locks are runtime state, so they never show in the plan files, in a git diff or in a commit, and the file goes away with a reboot. Every Session and the dashboard on the machine read the same file.
- `get_status` lists what is in use ("In use now: …"). The dashboard shows it small, under the goals' schedule line: *In use: dev window, by subagent: media run, 4 m*; it looks again every 15 seconds because the file is outside `.progressor/`.

### Changing another project's plan

`get_status`, `add_goal`, `add_hotfix`, `claim_goal`, `release_goal`, `update_goal`, `launch_readiness`, `move_goal`, `complete_goal`, `add_tasks`, `set_task_state`, `update_task`, `update_tasks`, `save_decision`, `save_note`, `save_milestone` and `save_risk` take an optional `project`: another project's plan to act on instead of this one's. Give its name or ID as the dashboard's project list shows them (the names of the projects in the registry and in the dashboard's Workspaces, without case), or the full path of its folder. A path is followed to its real folder, which must already have a `.progressor/` folder: a plan is started in a folder only with `start_project` (below). An unknown project, a name two projects share, or a folder without a plan is refused with a message saying so. Naming this project itself is the same as leaving `project` out.

In another project's plan:

- `get_status` shows its Goals, with the Tasks of each Goal that can be changed from here, and its Project rules.
- Unless you claim a Goal there, nothing is held, so the tools that change a Goal need `goal`. With `done: true`, `add_goal` records finished work.
- With the setting **Work on other projects from any folder** on (Settings › Other projects; on by default), `claim_goal` with `project` claims a Goal there for this chat, `add_goal` and `add_hotfix` take `claim: true`, and `release_goal` gives it back. The Goal is marked *updated from* this project. A Goal a live chat in that project holds is never claimed (no `takeover`, no `to`), and that project's chats see this claim as a live chat's. With the setting off, these are refused and only the changes below work.
- A Goal held by a Session that may still be running in that project can't be changed from here: every tool but `save_note` is refused with *Goal … is being worked on by an AI chat in that project (Session …, still running), so it cannot be changed from here.* A finished Goal takes only notes and `update_goal`; a dropped one, nothing. A Goal whose Session has ended can be changed; its old Claim is left for that project to clear.
- Each Goal, Task, decision or note added or changed gets an `updated from: <this project's name> at <ISO time>` line (see [the file format](markdown-format.md#changes-from-another-project)). A Goal not started yet whose Tasks move on is set to started, so it reads as paused.
- The answer ends with *That was in project …; it is marked there as updated from …* instead of where this project's work stands.

**Starting a plan from another folder.** `start_project` with `folder` (a full path) starts an empty plan in a folder that has none, adds it to the dashboard, and replies with the full path. A folder that does not exist, a path that is not a folder, a folder that already has a plan, or a home folder or drive top is refused, and nothing is created. It needs the same setting.

The project's own Session hears about those changes once: `get_status`, and Claude Code's hooks, add *Changed from elsewhere since you last looked (by an AI chat working in another project): …* listing the items (at most 8, then how many more). When it last looked is kept per project in `~/.progressor/seen.json`, beside the project registry.

While a tool reads and rewrites a plan, it holds that plan, so a Session in the project and a change from another project take turns instead of one overwriting the other. The hold is a small file in the system's temp folder; one left by a process that ended is taken over. If another Progressor holds the plan for more than 5 seconds, the tool answers *The plan in … is busy: another Progressor is changing it. Try again in a moment.*

Every tool that changes a claimed Goal (`add_tasks`, `set_task_state`, `update_task`, `update_tasks`, `move_task` (the Goal the Task is in), `start_detour`, `end_detour`, `save_decision`, `save_hand_test`, `attach_picture`, `ask_developer`, `reply_to_developer`, `complete_goal`, `release_goal`) takes an optional `goal`: the Goal's ID. It is needed only while the Session holds several Goals.

### Hotfixes

A hotfix is a Goal with a `hotfix: yes` line in the Roadmap and its bug report under a `## Report` heading in its Plan File, each line quoted with `> ` so no line of it is read as a Task. While a hotfix is not claimed (planned, or paused), `get_status`, the `Now:` line that ends other tools' answers and Claude Code's hooks start with `HOTFIX waiting: <goal> "<title>"`, telling the Agent to finish the task it is on, then claim it and fix it test first. A Session already holding a hotfix is not told. The held hotfix's status shows the report. The dashboard adds one with `POST /api/projects/<project>/hotfixes` (`{ "text": "<report>", "title": "<optional>" }`, the `notes` header), which also tells the Agent in a message to the whole project.

### Manual tests

Anything only the Developer can try goes in the Goal's manual-test list, not in the Agent's chat summary. The Developer marks each item on the dashboard (see [the dashboard](dashboard.md#manual-tests)) as works, doesn't work (with a short note) or won't test, and can undo a mark. `get_status` shows, for each Goal it lists: a count line, the items still not tried (with the Task each is about), and **New marks from the Developer since the last status**: each mark not yet shown, a failure with the Developer's note and the task that was added for it. Showing a mark records it as seen (a `seen: yes` line), so a mark appears as new once. `get_item` takes a manual test's ref (`progressor://<goal>/h2`), and Claude Code's hooks list the same in the status they add.

A failed result adds a pending Task to the Goal (`Fix: <the test>`, its summary holding the note, linked both ways) and reopens a finished Goal, or one waiting on its tests, as paused, so the next Session sees it. `complete_goal` while any manual test is not tried yet releases the Goal as built and waiting on the Developer's tests (a `waiting on: hand tests` line under it in the Roadmap, which older versions read as paused): it finishes by itself once the Developer marks the last one, and claiming it again takes the line off. The dashboard shows it as *Waiting on your tests*. Pass `unmarked_hand_tests_ok: true` to finish now, only when the Developer says to.

### Talking with the Developer

The Developer can write to the Agent on the dashboard, and the Agent can ask them there. Progressor cannot wake an AI chat or type into it, so this is a mailbox: what the Developer sends reaches the Agent at its next Progressor call. It is kept in `.progressor/talk/<goal>.md`, which Progressor keeps out of git with `.progressor/.gitignore` (see [the format](markdown-format.md#messages-and-questions)); only an answer's decision goes in the committed plan.

- **`attach_picture`** shows the Developer a screenshot or screen recording instead of naming a file in chat. Give its `path` and a short `caption` (up to 200 characters), and optionally the `task` (a task ID such as `t3`) or `hand_test` (such as `h2`) it is about; without either it belongs to the Goal. Allowed: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.webm` and `.mp4`, up to 10 MB each. The file is copied, never moved, to `.progressor/pictures/<goal>/` under a safe name such as `p3.png`, listed in that folder's `index.json` with the IDs `p1`, `p2`, ... Pass `remove` with a picture's ID to take one back (its file is deleted too). Pictures stay on this computer: Progressor writes `pictures/` into `.progressor/.gitignore` the first time (once, beside `talk/`). The dashboard shows them on the task, under the manual test, and in the Notes tab; the Developer clicks one to enlarge it.
- **`ask_developer`** asks a question with 2 to 4 short `choices` (and optionally the `task` it is about); the Developer clicks one or answers in their own words. Pass `withdraw` with a question's ID to take back one that no longer needs an answer. While a question is open, the dashboard shows the Goal as *Waiting on you*. The answer is kept on the question and added as a decision.
- **`reply_to_developer`** answers one of the Developer's messages (`message`, such as `m2`, and `reply`); the reply shows under it on the dashboard. Messages to the whole project (from **Message your AI** in the sidebar, kept in `.progressor/talk/_project.md`) reach whichever Session calls Progressor first, Goal or not, and stay listed in `get_status` until one answers with `whole_project: true`.

New messages and answers are shown to the Agent once, under **New from the Developer on the dashboard**: first thing in `get_status`, and at the end of the answer of any other tool call on this project's plan; messages to the whole project show whether or not the Session holds a Goal. Showing one writes its `seen` line. `get_status` also lists, for each Goal it holds, the messages not replied to yet and the questions still open, and names Goals nobody is working on that have news (without marking it seen, so the Session that claims them is shown it). In Claude Code, the prompt hook adds a line with what is new to every prompt, and the session-start status lists the same; the hooks only read, so the news is marked seen by the next `get_status`.

### The dashboard's write endpoint

The dashboard shows the plan and changes nothing but two things: asking a server to stop (`POST /api/servers/<pid>/stop`) and marking a manual test:

```
POST /api/projects/<project>/goals/<goal>/hand-tests/<id>
x-progressor: mark
content-type: application/json

{"mark": "doesn't work", "note": "it asked twice, then froze"}
```

`mark` is `works`, `doesn't work`, `won't test` or `clear` (undo); `note` (at most 500 characters, kept only with `doesn't work`) is optional. The answer is the updated manual test as JSON. The request is refused (403) unless it carries the `x-progressor: mark` header and an `Origin` of the dashboard's own page on localhost, so another web page cannot send it; like every dashboard request it is refused unless addressed to `localhost`, `127.0.0.1` or `[::1]`, and the server listens on the loopback interface only. Other answers: 415 for a body that is not JSON, 413 over 4 KB, 400 for a mark it does not know, 404 for an unknown project, Goal or manual test (a dropped Goal is 400). It writes through the same code as the tools, holding the plan's lock, and needs no Claim.

Talking with the Agent uses three more, with the header `x-progressor: talk` and the same checks (16 KB at most):

```
POST /api/projects/<project>/goals/<goal>/messages                {"text": "Use the blue logo"}     → 201, the message
POST /api/projects/<project>/goals/<goal>/messages/<id>/delete    {}                               → 200 (409 once the Agent has seen it)
POST /api/projects/<project>/goals/<goal>/messages/<id>/remove    {}                               → 200, read or not, with its reply; the Agent is not told
POST /api/projects/<project>/goals/<goal>/questions/<id>/remove   {}                               → 200 (409 while the question waits for an answer)
POST /api/projects/<project>/goals/<goal>/clear                   {}                               → 200, {"removed": n}: read or answered messages, and answered questions whose answer the Agent has seen
POST /api/projects/<project>/goals/<goal>/questions/<id>/answer   {"answer": "Follow the computer"} → 200, the question (409 if already answered or withdrawn)
```

A message is cut to 2000 characters and written on one line. Messages can go to any Goal that is not cancelled, held or not. `GET /api/projects/<project>/goals/<goal>` now also returns `messages` and `questions`, and each Goal in the roadmap answer has `openQuestions`.

`GET /api/projects/<project>/stats` returns the Dashboard page's numbers (the page at `#/dashboard`; the old `#/stats` address moves there), worked out from the plan each time (`src/stats.ts`): `goals`, `steps`, `time` (minutes worked, and the finished tasks with both an estimate and a time compared), `drift` (detours and how they ended, tasks added after one and tasks cancelled), `perDay` (tasks finished on each of the last 14 days, by local date), `longest` and `perGoal`. `GET /api/stats` returns the same added up across every project (`combineStats`), with `longest` naming each task's project and a `perProject` line for each (with `lastTwoWeeks` and `lastWeek`, tasks finished in the last 14 and 7 days). `GET /api/milestones` returns every project's milestones, planned beside actual, as `[{projectId, projectName, milestones}]`, for Home's Coming up. `GET /api/info` also returns `build`, which changes when the dashboard's page is rebuilt, so an open page can tell it is out of date.

Editing the project context (the rules, the Project context and the ideas) uses seven more, with the header `x-progressor: notes` and the same checks (16 KB at most):

```
POST /api/projects/<project>/rules                {"text": "Ask before deleting files", "hard": true} → 201, the rule
POST /api/projects/<project>/rules/<id>           {"text": "...", "hard": false}                  → 200, the rule (either field may be left out)
POST /api/projects/<project>/rules/<id>/delete    {}                                              → 200
POST /api/projects/<project>/context              {"text": "A shop for socks."}                   → 200 (empty text clears it; 400 over 4000 characters)
POST /api/projects/<project>/wishes               {"text": "Dark mode on phones"}                 → 201, the idea (400 over 300 characters)
POST /api/projects/<project>/wishes/<id>          {"text": "...", "granted": true}                → 200, the idea (either field may be left out)
POST /api/projects/<project>/wishes/<id>/delete   {}                                              → 200
```

Each change also sends a message to the whole project ("On the dashboard I added a rule…"), so the Agent hears of it at its next call and replies as it would to any message. An unknown rule or idea is 404; an empty one is 400. `GET /api/projects/<project>/roadmap` includes the `wishes`.

The dashboard's hub version is now 8, so a Progressor with this change takes the port over from an older one that cannot take these.

The rules and notes for every project (their own pages under For every project) use five more, with the header `x-progressor: global` and the same checks:

```
GET  /api/global                                  → {"rules": [{"id": "g1", "text": "...", "hard": true}], "computer": "...", "me": "..."}
POST /api/global/rules               {"text": "Never push without asking", "hard": true} → 201, the rule
POST /api/global/rules/<id>          {"text": "...", "hard": false}                     → 200, the rule (either field may be left out)
POST /api/global/rules/<id>/delete   {}                                                 → 200
POST /api/global/context             {"part": "computer", "text": "Windows 11."}        → 200 ("computer" or "me"; empty text clears it; 400 over 4000 characters)
```

They are kept in `global.json` beside `projects.json` (so `PROGRESSOR_REGISTRY` moves it too), read fresh by every Progressor server. The server's instructions, sent when an app connects, end with them (every hard rule, up to 10 others and *and N more*, each About text up to 600 characters), so they hold even in a folder with no plan; get_status shows all of them. Open pages get a `global` event when the file changes, by the dashboard or by an AI's tool call.

A goal's notes and decisions can be changed with four more, with the header `x-progressor: notes` (`_project` is the whole project's talk for the remove routes above too):

```
POST /api/projects/<project>/goals/<goal>/notes/<id>              {"text": "...", "resolved": true}  → 200, the note (either field may be left out)
POST /api/projects/<project>/goals/<goal>/notes/<id>/delete       {}                                 → 200
POST /api/projects/<project>/goals/<goal>/decisions/<id>          {"text": "..."}                    → 200, the decision
POST /api/projects/<project>/goals/<goal>/decisions/<id>/delete   {}                                 → 200
```

Each goes through the same code as the tools, under the plan's lock, so it is in the plan's history, and leaves a message on the goal ("On the dashboard I changed note n1…") for the Agent. An unknown note or decision is 404; an empty text is 400. Clearing the Project context (`POST /api/projects/<project>/context` with an empty text) tells the Agent it was removed.

Taking a project off the dashboard uses one more, with the header `x-progressor: remove-project`:

```
POST /api/projects/<project>/remove   {}   → 200, {"removed": "<project>"}
```

It removes the project from `projects.json` and adds it to `hidden.json` beside it, so a Workspace scan does not bring it back. Its folder and `.progressor/` are not touched. When a Progressor server starts in that folder again, it is taken off `hidden.json` and shows again. The hub version is now 10.

## `progressor-mcp` commands

| Command | What it does |
| --- | --- |
| `progressor-mcp start [--background \| --at-login]` | Starts Progressor: the dashboard and every AI app's connection (`http://localhost:23682/mcp`), in one process. Without an option it runs in the terminal until Ctrl+C; `--background` runs it in a process of its own until you log out; `--at-login` starts it at every login, and now. See [running Progressor](dashboard.md#running-progressor). |
| `progressor-mcp status` | Says whether Progressor runs, its address, version, memory and how many AI chats are connected. |
| `progressor-mcp stop [--at-login]` | Stops it; `--at-login` also stops starting it at login. |
| `progressor-mcp` | For apps that can only start a program: passes the app's messages on to the running Progressor (starting it if needed). Apps that can connect to an address should use `http://localhost:23682/mcp` instead, which saves a process per chat. |
| `progressor-mcp init [folder] [--yes] [--no-server]` | Sets a project up: the server in `.mcp.json` (left out with `--no-server`), Claude Code's hooks in `.claude/settings.json`, the note in `CLAUDE.md` and `AGENTS.md`, and an empty Roadmap. Lists the changes and asks first; `--yes` skips the question. Running it again changes nothing unless something is missing. |
| `progressor-mcp init [folder] --remove [--yes]` | Takes all of that out again, leaving `.progressor/` alone. |
| `progressor-mcp dashboard [folder] [--no-open] [--forget <folder>]` | Opens the dashboard on every project in a folder, with no AI app running. See [the dashboard](dashboard.md#the-dashboard-without-an-ai-running). |
| `progressor-mcp daemon <start\|stop\|status\|install\|uninstall>` | The older spelling of `start --background`, `stop`, `status`, `start --at-login` and `stop --at-login`; it still works. |
| `progressor-mcp sync <folder [path] [--only-this]\|connect [repo] [--only-this]\|off\|status\|now\|add\|remove\|all\|link <key>\|unlink\|clashes [newest\|main\|both]\|use <id>>` | Keeps every project's plan the same on your computers: `folder` does it through a folder that Dropbox or the like keeps on each of them (without a path: the one that already holds your plans, else it lists those found; each computer writes only `Progressor plans/computers/<id>`, and works in `~/.progressor/plans-folder`), `connect` through one private git repo: finds or makes `<you>/progressor-plans` with `gh` (or takes `owner/repo` or a URL), clones it to `~/.progressor/plans`. Either turns sync on; `now` syncs at once; `add`, `remove` and `all` choose which projects sync (run `add`/`remove` in a project's folder; `connect --only-this` starts with just that project); `link` ties this folder to a plan key such as `github.com/owner/repo`; `clashes` lists what two computers both changed and sets how that is settled; `use` brings back the version that lost. See [Plans on every computer](sync.md). |
| `progressor-mcp port [number] [--move]` | Shows the port Progressor answers on (23682, or 4747 on a computer that had Progressor before 1.7) and what still connects to another one; with a number, changes it. A running Progressor moves by itself and goes on answering at the old address while an app or project still connects there; `--move` puts the new address in their settings. See [the port](dashboard.md#the-port). |
| `progressor-mcp hook <session-start\|prompt>` | Claude Code's hooks: prints the plan for the AI. |
| `progressor-mcp --version` | Prints the version. |

## Environment variables

Set these in the `env` of the `progressor` server in your app's MCP settings.

| Variable | What it does |
| --- | --- |
| `PROGRESSOR_ROOT` | The project folder for when no project folder is open. The folder the app reports as open (MCP roots) and then `CLAUDE_PROJECT_DIR` come first; without any of them, the folder the server starts in. A connection shared by chats in different folders (Claude Desktop's Code tab) doesn't use it: each call names its `project`. |
| `PROGRESSOR_PORT` | The port, instead of the one kept on this computer (see `progressor-mcp port` above); it can then not be changed in Settings. If the port is taken, the next free one is used. |
| `PROGRESSOR_HOST` | The address the dashboard listens on (default `127.0.0.1`). The Docker image sets `0.0.0.0` so the page can be reached from outside the container; requests must still be addressed to `localhost`. To open the dashboard from other devices, use **Settings › Connections** instead (not available while this is `0.0.0.0`). |
| `PROGRESSOR_DASHBOARD` | `off` runs without the dashboard. |
| `PROGRESSOR_EDITOR` | The editor files open in from the dashboard; see [choosing the code editor](dashboard.md#choosing-the-code-editor). |
| `PROGRESSOR_REGISTRY` | Where the list of projects for the dashboard is kept (default `~/.progressor/projects.json`). |

## Claude Code's hooks

Two hooks put the plan in front of the AI without it having to ask. Without them, what the Developer writes on the dashboard reaches the AI only at its next Progressor call, so `get_status` says when they are missing:

- **At session start, on resume and after the conversation is summarised**, the full status: the Goal, the current Task, any open Detour, the Tasks with a subagent or waiting on the Developer, the next Task, the Goal's decisions and open notes, and the Project rules (hard rules first, marked `HARD RULE`).
- **After an AI chat in another project changed this plan**, at the next session start or message, one more line: *Changed from elsewhere since you last looked (by an AI chat working in another project): …*, said once.
- **On every message**, one line, such as `[Progressor] Goal: Ship OAuth login · Task: t2 Fix callback redirect loop · Next: t3 End-to-end tests · updated 12 min ago`. It ends with how long ago the Goal's plan last changed (the Plan File's time), such as `· updated 12 min ago`; after 30 minutes it adds `, may be out of date; call get_status`, since the line can still name a task a subagent finished long ago. With several Goals in progress, only a Goal whose plan is that old is flagged. It is left out when no Goal is being worked on.

`progressor-mcp init` adds them. By hand, with Progressor installed globally, add this to `.claude/settings.json` in the project (or `~/.claude/settings.json` for every project), merging into any `hooks` already there:

```json
{
  "hooks": {
    "SessionStart": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook session-start" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "progressor-mcp hook prompt" }] }]
  }
}
```

The hook reads `.progressor/` straight from disk, so it needs no running server, and prints nothing in projects without Progressor. The prompt hook prints its reminder only when it differs from what it last told the same chat (Claude Code's `session_id`, remembered in `~/.progressor/prompt-told.json`), so a message sent while nothing changed costs no context. In a subagent chat started in a git worktree of the project, the session-start hook prints instead that the chat is a subagent, the task its branch is for (as in [tasks following git](#tasks-that-follow-local-git)), and the same rules block as `get_status` with `for_helper: true`, so nobody pastes the rules into its brief; its prompt hook prints nothing. It never blocks a message: if anything goes wrong, it stays silent. `npx -y progressor-mcp hook ...` works too, but adds about 1.5 seconds to every message, so the global install is recommended.

Each hook also counts token use (`.progressor/cost/tokens.json`, ignored by git): it reads what is new in the chat's transcript (`transcript_path`) and adds each reply's tokens to the goal and task the chat had started, following its own `claim_goal`, `update_tasks`, `complete_goal` and `release_goal` calls (and `start_task` and `complete_task` in chats from older versions). Sub-agents' transcripts (`<transcript>/subagents/*.jsonl`) are counted too, on the task their chat was on. A subagent chat in a git worktree of the project claims nothing, so its tokens go to the task its branch is for. `init` also adds a `Stop` hook (`progressor-mcp hook stop`) that counts a reply as soon as it ends; it prints nothing, and a setup without it still works. `GET /api/projects/:id/cost` gives each goal's and task's tokens, and money once prices are set (Settings, `cost.inputPrice` and `cost.outputPrice`, dollars per million tokens; cache writes count at 1.25 times input, cache reads at a tenth).

## The files

Everything lives in `.progressor/` in the project:

- `roadmap.md`: the Goals in order, with their Done when lines and Claims, and the Project rules (a hard rule has a `hard: yes` line). A hotfix has a `hotfix: yes` line.
- `goals/<id>.md`: one Plan File per Goal, with its Tasks, decisions, notes, manual tests and Detours.

They are plain markdown, written only by the server's tools. Locks on shared resources are not in them (see [Locks on shared resources](#locks-on-shared-resources)). An example Plan File:

```markdown
# Ship OAuth login

## Tasks

- [x] Add the /login route ^t1
  - summary: Serve the login page and redirect to the provider with the client ID and state.
  - code: `src/routes/login.ts`
- [/] Fix callback redirect loop ^t2
  - summary: Callback re-sets the session cookie on every hit; only set it after token exchange.
  - code: `src/auth/callback.ts`
  - code: `src/auth/session.ts:42`
- [ ] Add logout ^t3

## Detour: Fix flaky token refresh ^d1

- branched from: ^t2
- reason: The callback tests fail randomly because token refresh races the cookie write
- status: open
```

The full format is in [markdown-format.md](markdown-format.md).

## Estimates, the subagent limit and the schedule

- **Estimates** are written like `45m`, `2h` or `1h 30m` (also `90 min`, `1.5h`, `2 hours`; days are not taken). A Task's goes in an `estimate` line; a Goal's, in roadmap.md, covers its open Tasks that have none, else a Goal's estimate is the sum of its open Tasks'.
- **Time spent** is clocked by the tools: a `timing since` line is added when a Task becomes in progress, with a subagent, waiting on you or checked, and when it becomes done, released, dropped or pending again the stretch is added to its `time spent` line. Pausing (back to pending) does not count.
- **Waiting time** is recorded beside it, without changing it: a task waiting on you or on someone carries a `waiting since: <time> <who>` line (who is `the Developer` or the person's name, such as `CI`); when it leaves that state, or changes who it waits on, the stretch (under half a minute is dropped) is written to a `waited: CI <time> 45m; the Developer <time> 20m` line, newest first, 20 kept. get_item lists a task's waits (a running one counted to now); get_item of a goal and get_status for each held goal add `Waited: 3 h 50 m on CI (1 h 10 m today), 20 m on the Developer` when there was any; the dashboard shows the same line on the goal page and each task's waits in its details. No tool parameter is involved: `set_task_state` and `update_tasks` already move tasks into these states.
- **The subagent limit** is a `helpers at once: 2` line on one Project rule. It lives on a rule because it is one: it reads as a rule in every place rules are shown (get_status, its rules block for subagents, the dashboard), so subagents are told about it in their brief, and it needs no new tool. Handing out one Task too many is not refused, since the AI may have a reason; the answer carries a warning. A rule for everything (`global: true`) can hold the limit too, as a `helpersAtOnce` field in `~/.progressor/global.json`; the lowest limit wins. Subagents are counted from the chats running in the project (their servers' records, subagent chats in git worktrees included): every chat but one is a subagent, so an orchestrating chat plus its subagent is one. Tasks marked with a subagent still count when there are more of them, for subagents that don't run Progressor. `get_status`, the per-message hook and the dashboard's Active sessions box all say when the limit is passed.
- **The schedule** is a greedy list schedule. The open Tasks of the open Goals are taken in Roadmap order, then Task order. Tasks in progress or with a subagent run now, with what is left of their estimate; at most as many Tasks run at once as the subagent limit allows (without one, as many as run now, at least one), and each next Task starts as soon as one finishes. Tasks waiting on you or checked add no time. A Task without an estimate counts as no time and is counted as *not estimated*, so a finish leaves those out instead of guessing.

## Subagent work left behind

Subagent info (`helper_branch`, `helper_folder`, `helper_label`) and checked evidence (`evidence`) are optional notes on a Task, shown in get_status, in get_item, and on the dashboard task (under the summary: *Checked: 715 passed, live send OK* and *Subagent: Sonnet · branch feat/export · folder /home/me/wt-export*).

get_status also warns about subagent work that may have been forgotten, with a line starting `Warning:`:

- A Task that is done, dropped or released, with a subagent branch recorded, where that branch still exists in the project's git repository and has work that is not part of the project's current branch (HEAD). Releasing a Task keeps its subagent info, so this still works after a release; once the branch is merged or deleted the warning goes away by itself.
- A Task checked for more than a day and still not released.

The branch check runs two read-only `git for-each-ref` commands in the project folder, each with a 2-second limit, only when some finished Task has a subagent branch recorded. If git is missing, slow or the folder is not a repository, the check says nothing and get_status is unaffected. It covers every Goal on the Roadmap, not just the ones this Session holds.

## Tasks that follow local git

A chat started in a linked git worktree (what Claude desktop makes for each subagent chat) serves its main checkout's plan, when that has a `.progressor/`. Its server record (`servers/<pid>.json`) carries `worktree` and `branch`, and `liveSessions` passes them on.

A task links to a branch by `helper_branch` on the task, or else by a local branch whose name holds the task ID as a word of its own: `t3-export`, `feat/t3` and `x_t3` match `t3`; `t30` does not (first match in name order). Only the tasks of goals a chat holds are looked at.

On each tool call of a chat that holds goals (at most once every 30 seconds per chat, never in the dashboard or another project's plan), Progressor runs `git for-each-ref` twice (all branches, and those merged into HEAD) and, for linked unmerged branches, `git log HEAD..<branch>`, each with a 2-second limit:

- A pending or in-progress task becomes **with a subagent** (branch, the worktree folder and `chat <session>` recorded) while another live chat works in a worktree on its branch.
- A task that is not finished becomes **done**, with the branch and commits, when its branch exists and is merged into HEAD. The commits are the ones last seen ahead of HEAD, kept in memory; a branch never seen with commits of its own is not taken for finished (a new branch is also "merged"), unless its merge commit is found: on HEAD's first-parent line, a merge whose second parent is the branch tip (`GitFacts.mergedInto`), which also gives the commits, so a merge made while this chat made no calls still closes the task. A branch linked only by its name must have been merged after the task started (or, with no start time, after the goal was claimed), so an old branch holding the task ID is not taken for its work; a branch recorded on the task by `helper_branch` has no such limit. A fast-forward leaves no merge commit, so it still needs its commits to have been seen.
- Done, released and dropped tasks are never touched.

The tool's reply ends with one line, such as `Kept in step with git: t3 is done (branch t3-export merged, commits a1b2c3, d4e5f6); t4 is with a helper (chat s-1a2b3c on branch t4-docs).` Nothing to do means no line. If git or the plan cannot be read, nothing happens and the tool call is unaffected.

Tasks follow pull requests the same way, from the answers ci.ts keeps (`~/.progressor/ci/`, shown on the dashboard too). A refresh now also looks up the branch of each open task (the one recorded with its subagent info, else, from the chat's sync, one naming the task) and lists the repository's 30 most recent pull requests (GitHub `pulls?state=all`, Gitea `/pulls?state=all`), keeping for each any `progressor://<goal>/<step>` refs in its title or body. A task links to a pull request by its branch (as above) or by such a ref. On the same sync, for the goals the chat holds:

- **Merged** pull request: the task is done, with the pull request's head commit and merge commit (short hashes) and its branch, unless it is already finished.
- **Open** pull request whose checks all passed: a pending, in-progress or with-a-subagent task becomes **checked**, with the evidence `CI passed on PR #12`.
- Failed or running checks, and closed pull requests, change nothing.
- As for branches, a pull request found only through a branch linked by name must have been merged (or opened) after the task started, or after the goal was claimed; a ref or a branch recorded on the task has no such limit.

The sync only reads the kept file and starts a background refresh (at most once every 5 minutes per project, and only while some task is open); it follows the Settings switch for pull requests and checks, and does nothing without a git remote, `gh` or network.

## Reports on a task

A subagent's write-up belongs on the task, not in a notes folder nobody finds. `attach_report` keeps it under `.progressor/reports/<goal>/<id>.md` (IDs `r1`, `r2`, ... per goal; several per task are fine), beginning `# <title>` and the lines `- step: t3` and `- written: <time> by <session>`, followed by the text. It refuses an unknown or dropped goal or task and anything over 200 KB. A finished task keeps its reports. The dashboard lists a task's reports in its details (`GET /api/projects/:id/goals/:goal/reports`) and shows one rendered as markdown (`GET .../reports/:id`). A subagent chat in a worktree is told at session start to attach its report to its task.
