# Progressor

Progressor keeps an AI agent and the human it works with focused on the same goal across long sessions, context compression and distractions, by keeping a shared, live record of what is planned, what is done, and what came up along the way.

These are the terms the code, the Agent's tools and the files use, and everything a person reads (the dashboard and the guides) uses the same ones: Task, Detour, Done when, Project rule and so on. A few tool and field names keep older words (`save_standing_instruction`, `save_hand_test`, `launch_readiness`, `for_helper`, `outcome`), and each entry below says "formerly" for a word that was renamed, so a search for the old word still finds it. The dashboard shows a few statuses in plainer wording (dropped is *cancelled*, a Task waiting on the Developer is *waiting on you*). The [reference](docs/reference.md) has the full list.

## Language

### People

**Developer**:
The human working on the project alongside the Agent.
_Avoid_: User, human, owner

**Agent**:
The AI coding assistant that keeps the progress record up to date while it works, and makes planning decisions unless the Developer takes them over.
_Avoid_: AI, assistant, bot, model

**Project rule** (formerly Standing Instruction; the tools still say `standing_instruction`):
A lasting rule from the Developer about how the Agent should behave in one Project, such as "ask me before recalibrating", kept so it survives context compression and new Sessions. One the Developer says must never be broken is a **hard rule**: it is listed first, marked HARD RULE (the dashboard says *Must*), and goes into every subagent's brief. A rule for all the Developer's projects is a **Global rule** (formerly Rules for everything; the Global rules page, `#/global-rules`).
_Avoid_: Preference, setting

**Subagent limit** (formerly Helper limit):
The most Tasks that may be with a subagent at once in a Project, set on one Project rule (such as "at most 2 subagents in parallel"). Handing out one more is not refused, but warned about. A project's own limit replaces a limit set on a Global rule, higher or lower. Without either there is no limit.
_Avoid_: Concurrency, max parallel, quota

**Subagent** (formerly helper; the tools still say `helper` and `for_helper`):
Another AI the Agent hands a Task to, so it works on the side while the Agent carries on. Its Task is marked *with a subagent* (the task state is still spelled `with a helper`).
_Avoid_: Worker, assistant

**Project context** (formerly Important context or Project notes):
The one page per Project holding its lasting background (what it is, key facts, choices that hold project-wide), written by the Agent and shown in full with the Project rules at every session start. Not for rules, which are Project rules.
_Avoid_: Notes, memory, project info

**Session**:
One Agent conversation, including any sub-agents it spawns, working on the Goals it has claimed: usually one, several when subagents work on different Goals.
_Avoid_: Thread, chat, instance, connection

**Claim**:
A Session's exclusive hold on a Goal while it works on it; released when the Session ends, leaving the Goal paused.
_Avoid_: Lock, assignment

### Places

**Project**:
A folder that has been initialized for Progressor, meaning it has its own `.progressor/` holding its Roadmap.
_Avoid_: Repo, app, codebase

**Workspace**:
Any folder Progressor is pointed at, together with every Project found inside it.
_Avoid_: Root, parent folder, monorepo, directory

**Feature switch**:
The on/off switch for one optional part of Progressor under Settings › Features (its pages, its AI tools, its background work and reminders), with the presets Lite and Full (the default: every feature on). Everything outside the core plan (Goals, Tasks, notes, Manual tests, rules) has one; off hides and stops it without deleting anything.
_Avoid_: Plugin, module, toggle, flag

**Settings page**:
One of the small pages Settings is split into (Look, Notifications, Phone and network, Features, Usage insights, Goals, Estimates & cost, Checks, Manual tests, Sync, Sharing, History & releases, Memory, Advanced, About), each at `#/settings/<page>`. A feature with settings of its own gets a page to itself. Formerly grouped into fewer pages: Other devices (now Phone and network), AI & plan (now Goals, Estimates & cost, Checks, Manual tests, Sync and Sharing) and History & releases; their old addresses still open the right page.
_Avoid_: Settings group, tab, panel

### Planning

**Roadmap**:
The ordered list of Goals for a project.
_Avoid_: Backlog, plan list

**Goal**:
A result being worked toward, such as "Ship OAuth login".
_Avoid_: Objective, epic, project

**Done when** (formerly Outcome or Finished when; the tools still say `outcome`):
One line saying what done looks like for a Goal, used to judge whether it is finished.
_Avoid_: Acceptance criteria, definition of done, success metric

**Plan File**:
The markdown file that holds one Goal's Tasks, Decisions, Notes, Manual tests, Messages, Questions and Detours, and the place every one of them can be opened.
_Avoid_: Audit file, progress file, todo file

**Task** (formerly called a step in the dashboard and guides):
A planned piece of work toward a Goal, with a short title, the files it touches and a summary of the change it makes. It is pending, in progress (the Agent's own current work, one per Goal), with a subagent, waiting on you (the Agent is waiting on the Developer), checked (a subagent's work checked, not yet merged), done, released (merged and out) or dropped. A Task that belongs in another Goal can be moved there: it gets a new ID in the other Goal, and the old one stays as a dropped trace saying where it went.
_Avoid_: Todo, item, ticket

**Manual test** (formerly hand test or thing to try; the tools still say `hand_test`, and the plan file says `Hand tests`):
Something only the Developer can try by hand, added to a Goal by the Agent (the Manual tests page lists them all; formerly Things to try). The Developer marks each one on the dashboard as works, doesn't work (with a note) or won't test, and can undo it. A failure adds a pending Task to the Goal, linked back to the manual test; `get_status` shows open manual tests and new marks, and a Goal can't be completed while one is not tried yet, unless the Agent overrides it.
_Avoid_: Checklist item, QA item

**What to check**:
Two or three plain things the Agent suggests the Developer look at or click to see what a finished Goal changed, such as "Open Settings › Sync and press Sync now", written by the Agent when it completes the Goal (`check` on `complete_goal`). It is a reading guide for the person, never required and never marked. Not a Manual test: a Manual test is something to try that the Agent tries itself and records as works or doesn't work.
_Avoid_: Review checklist, acceptance test

**Message**:
Something the Developer wrote to the Agent about a Goal on the dashboard (the box says *Write to your AI about this goal*). It is shown to the Agent once, at its next Progressor call, and the Agent answers it with a reply. Kept in the Goal's Plan File.
_Avoid_: Chat, comment, ticket

**Question**:
Something the Agent asked the Developer on the dashboard, with 2 to 4 choices to click (or an answer in their own words). An open question makes the Goal wait on the Developer; the answer is shown to the Agent once and kept as a decision.
_Avoid_: Prompt, poll

**Estimate**:
How long a Task, or a Goal as a whole, is expected to take, such as 45m or 2h, set by the Agent when it plans and updated when it learns more. A Goal's estimate is the sum of its open Tasks' unless the Goal has one of its own.
_Avoid_: Points, effort, size

**Time spent**:
How long a Task actually took: clocked from when it is started or handed to a subagent until it is done, released or dropped. Time while it is pending again (paused) does not count.
_Avoid_: Actual, duration, logged time

**Schedule**:
A rough plan in time worked out from the Estimates, the Roadmap's order and the Subagent limit: what runs now, what comes next, and when each open Goal and the whole Roadmap should be done. Tasks without an Estimate are counted as not estimated, never guessed.
_Avoid_: Timeline, forecast, Gantt

**Decision**:
A choice made along the way for one Goal that is not a lasting project rule, such as "old models get thinking on/off only", kept in the Goal's Plan File so it survives context compression. A decision made during a Task is linked to it (a `task:` line) and shown on that Task.
_Avoid_: Rule, choice, ADR

**Note**:
Something spotted that belongs to a Goal, often while working on another one, such as a bug found during cleanup that belongs to the Voice Goal; open until it is resolved.
_Avoid_: Todo, comment, issue

**Change from elsewhere**:
A change an Agent working in one Project makes to another Project's Roadmap or Plan Files, through the tools' `project` input. Each item it adds or changes there is marked `updated from` the Project it came from (the dashboard shows *Updated from …*), it never takes a Claim there, and it leaves Goals that a running Session holds alone, but for Notes. That Project's own Session is told about it once.
_Avoid_: Remote update, cross-project write, external change

**Detour** (formerly side trip):
A point where the work actually being done splits off from a Goal's planned Tasks, with a Reason explaining why.
_Avoid_: Side quest, distraction, tangent

**Recalibration**:
Ending a Detour by rethinking the rest of the Goal and replacing its remaining Tasks with a new Task list.
_Avoid_: Replan, reset

**Return**:
Ending a Detour by going back to the original Task list, optionally adding the Detour's intended work as new Tasks at the end.
_Avoid_: Revert, rollback, undo

**Merge back**:
Ending a small Detour as done, leaving the planned Tasks unchanged.
_Avoid_: Close, resolve

**Idea**:
A feature or improvement the Agent thought of during the work and parked in `roadmap.md` for later rather than done now. Since 0.6 these are no longer added; older Roadmaps keep theirs. Not the same as the Developer's **Ideas page** below.
_Avoid_: Backlog item, feature request

**Ideas page** (formerly the Wishlist; an item was a wish):
What the Developer wants from the project as a whole, written on the dashboard's Ideas page (`#/ideas`; the file is still `wishlist.md`). The Agent only reads it, and turns an idea into a Goal.
_Avoid_: Backlog, feature request

**Promotion**:
Turning an Idea into a Task or a Goal.
_Avoid_: Conversion, acceptance

**Project note** and **Tag**:
A point worth keeping that belongs to no one Goal, filed under one or more tags (short lowercase words), kept in `notes.md` and shown on the dashboard's Notes page. Part of Tagged notes, which starts switched off. Not a Goal note, which belongs to a Goal and is dealt with later.
_Avoid_: Memory, label

**Resource lock**:
A claim on a named shared thing (a single-instance dev window, plasmashell) that only one Session or subagent may use at a time. Held by a Session, optionally for a labelled subagent; it frees itself when its time is up or its Session ends. Runtime state in the system's temp folder, not part of the plan. In everyday words: "in use".
_Avoid_: Mutex, semaphore (and not a Claim, which is on a Goal)

### On the dashboard

**Board**:
A Project's first page (`#/board`): its Goals in four columns, Planned, Under way, Inbox and Done, each card with its Tasks done out of all, the Task under way and what waits. Done shows the latest few, with Show all.

**Statistics** (a Project's; formerly its Dashboard):
A Project's numbers and its activity feed, which hides routine lines until *Show everything*. It keeps its old address, `#/dashboard`. The Statistics page for every Project is `#/statistics`.

**Inbox** (formerly Needs you):
The part of Home listing the Goals and Risks waiting for the Developer: a question, a manual test, an approval, a failed check.

**Active sessions** (formerly Working now):
The Sessions working on a Project right now, shown on Home and under a Project's links.

**Health check** (formerly Plan check-up):
The plan looking itself over for things that look wrong, once per Session, and repairing what it safely can.

**Release checklist** (formerly Ready to launch?):
The page, kept with `launch_readiness`, listing what still stands before a launch or the next release (`#/release`).
