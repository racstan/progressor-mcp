# The dashboard

The dashboard is a page in your browser that shows what your AI is doing, live. Open **http://localhost:23682** while Progressor runs (`progressor-mcp start --at-login` keeps it running from login; see [running Progressor](#running-progressor)): your AI gives you the exact link when it starts, or ask it *"Where's the dashboard?"*. Keep it beside your AI's window, or in a tab. It updates by itself; you never need to refresh.

The dashboard shows the plan. The one thing you do on it yourself is mark the things your AI asks you to try by hand (see [Manual tests](#manual-tests)); to change anything else in the plan, tell your AI.

## Finding your way

**The walkthrough.** The first time you open the dashboard in a browser, a short walkthrough opens with a welcome that says, in bold, that Progressor is free (there is no paid version or subscription, so anyone selling one is not us), then six tasks point at the main parts of the page: Home and your projects, a goal and its tasks, Inbox, Message your AI, the project's Dashboard and Calendar, and Settings. It shows them on a sample project, **Sample: Recipe box** (marked **Sample** in the top bar), so it looks the same for everyone and works before your first project; when it ends, the page goes back to exactly where you were, with your own projects. The sample lives only in the page: it's never saved, added to your projects, found by search, or seen by your AI. **Next** and **Back** move through it. **Skip the walkthrough**, the **×** in its corner or Escape close it for now, and it comes back once the next time you open the dashboard; finishing it, or closing it with **Don't show again** ticked, puts it away for good. It never stops you using the page; **Take the walkthrough** in the ❓ Help menu always brings it back, and so does **Take the walkthrough** in Settings › Look, where **Show the walkthrough when the page opens** makes it open each time until you finish it or turn that off. A browser that used an earlier Progressor doesn't get the walkthrough by itself, just What's new.

**Breadcrumbs** at the top of every page say where you are: *Home* on Home, *Home › Settings*, *Home › Bindery › Calendar*, or *Home › Bindery › Ship OAuth login* on a goal. Click **Home** to see every project, or the project's name to go back to its goals. On a phone the middle of the trail shortens, with *…*, instead of running off the screen.

In a project, the sidebar has **Home** at the top, then the project's own pages under its name: **Dashboard** first, then Hotfixes, Message your AI, Project context, Ideas, Milestones, Risks, Release checklist, Calendar, History and Handoffs. **Settings** comes after them, then the project's goals. On Home, the sidebar has Home, Settings and your projects. Point at a project there (or move to it with the keyboard) and a small **×** appears: it removes the project from the dashboard, after you confirm. While it is being removed the sidebar says so, and if the dashboard is too busy to answer within 20 seconds it says that and offers **Try again**. Only the dashboard forgets it: its folder and its plan are not touched, and it comes back by itself if your AI uses Progressor in that project again.

Each project page's heading and browser tab say which project it is about, such as *Bindery Dashboard*, *Bindery project context* or *Message your AI about Bindery*, so you always know which project you're looking at. Settings is for every project, so it is just *Settings*.

## At the top of a goal

A banner says, in one glance:

- **What the AI is working on**: *Contact form: working on "Send the email"*. If a task is waiting on you, that comes first (see below).
- **Done when**: what done looks like for this goal.
- **⏱ How long**: *Estimated 4 h 30 m · done in about 1 h (3 tasks not estimated)*: what your AI expects the goal's open tasks to take, and when, by the schedule, it should be done. It shows once your AI has estimated some tasks.
- **The status line**, with a coloured dot:
  - 🟡 **Waiting on you**: a task needs you, for example to try something out by hand. It comes before every other status. See *Waiting on you* below.
  - 🟢 **AI working** · task 3 of 7 · last update 2 min ago: your AI is on it.
  - 🟢 **Subagents working** · 3 of 5 tasks with subagents · last update 19 min ago: your AI handed tasks to subagents, which can take most of an hour. It stays this way, however long the plan stays unchanged, until each task comes back.
  - 🟠 **AI waiting**: your AI's chat is open, but nothing has changed for 15 minutes and no task is with a subagent. It's most likely waiting for you: check the chat.
  - 🟠 **AI stopped**: the chat that was working on this has closed. Open a chat and say *"carry on"*.
  - **Paused**: no AI is working on this goal right now.
  - **Not started**, **Finished** or **Cancelled**.

When the AI is on a detour, the banner turns orange and says what it's doing and why.

If the latest change to the goal came from an AI chat working in another project, the status line ends with *updated from* and that project's name. See *Updated from another project* below.

Next to the status, a few small labels may show:

- **Waits on …**: the goal waits on another goal that isn't finished yet; click **›** to open it. Its expected finish starts after that one's.
- **Release 1.4.0**: a release goal. Under the title, **Bundles** lists the finished goals that go into it; your AI writes the changelog entry and the new version from them.
- **Comes back every week**: a goal that comes back by itself (see [Goals that come back](#goals-that-come-back)).

On a finished task, a line such as *2 commits on main · 715 passed* shows the work that went into it, with each commit linked when your project is on GitHub, GitLab or Gitea. *Not saved in git yet* means some of its files still had changes nobody had committed when it was finished.

When your project is on GitHub or Gitea, a finished task also shows the pull requests its work is in, such as **Pull request #12** (or *Pull request #12, merged*), each a link to the pull request, and how the automatic checks (the tests and builds your git host runs) went: **Checks passed**, **Checks failed** or **Checks running**. A task whose checks failed or are still running says so on its row too, without opening it. Under the goal's title, the goal shows all its pull requests and the checks of its most recently finished task. In Dark, a failed badge is filled in and a running one has a dashed border and a gently pulsing dot; Light colours them green and amber. An open goal whose latest checks failed shows in **Inbox** on Home as *Checks failed on its latest work*. GitHub is asked through the `gh` command, so it needs `gh` installed and logged in; Gitea uses the token in `GITEA_TOKEN`. The page shows what it last found at once and looks again every few minutes in the background; without a remote, `gh` or a network connection there are simply no badges.

**Copy for your AI** copies a description of the goal that you can paste into any AI chat, to ask about it or change it.

### What to check

At the top of a finished goal, a **What to check** box lists 2 or 3 plain things your AI suggests you look at or click to see what changed, such as *Open Settings › Sync and press Sync now* or *Check the new Board on your phone*. Your AI writes them when it finishes the goal. On the Board, the goal's card says *3 things to check*; point at it to read them. It's a reading guide, not a test: nothing to mark, and you can skip it. Manual tests are different: they're things to try, which your AI tries itself. Goals finished before this existed show no box.

## The map

Each task is a stop on a line, left to right. A filled stop with a tick is done; the pulsing one is being worked on now; empty ones are still to do. Long plans wrap onto several rows.

Besides *to do*, *working on it*, *done* and *cancelled*, a task can be in one of four more states. Each has its own colour and mark, in the map, the list and the legend under the map (the Glossary lists them all, under **Marks on a task**):

| Looks like | Means |
| --- | --- |
| 🔵 A half-filled blue ring, **With a subagent** | The AI handed this task to a subagent, another AI that works on it on the side. Several tasks can be with subagents at once. |
| 🟡 A filled amber **!**, **Waiting on you** | The AI needs you for this task, for example to try something out by hand. |
| 🟢 A teal ring with a tick, **Checked** | The AI looked over the subagent's work and it holds up. It isn't merged or released yet. |
| ✅ A filled tick with an outer ring, **Released** | Done and out: merged, shipped, installed or published. It counts as done in a goal's progress. |

Click a stop and its details say in a sentence what its state means.

**Click any stop** to see what the task does, and to copy it for your AI. Scroll to zoom, drag the background to move around, and use **⤢** to fit the whole map on screen.

Three buttons at the top switch how you see it:

- **⇢ Across**: the map, left to right (the default).
- **⇣ Down**: the map, top to bottom, for long plans.
- **☰ List**: the tasks as a plain list, with what each one does.

## Waiting on you

When any task of a goal is waiting on you, the whole goal says so, so you can see at a glance that something needs you:

- In the sidebar, the goal turns amber with a pulsing dot and says **Waiting on you** instead of *AI working*. Hover it to see how many tasks are waiting.
- At the top of the goal, the banner turns amber and lists the task or tasks waiting on you. Click one to see its details.
- On the map the task has an amber **!** and **WAITING ON YOU** above it; in the list its row is highlighted.
- In **All projects**, the goal says **Waiting on you** and its project shows the same note and comes first in the list.

A question from your AI makes the goal wait on you in the same way; answer it in the [talk box](#talk-with-your-ai).

**Ways to go.** For a big choice your AI may offer 2 to 4 options as cards side by side, each with a picture and a line about it, and **Recommended** on its own pick. **Pick this** chooses one; **Show me other options** asks for new ones. You don't have to do anything: after the wait set in Settings it goes ahead with its pick and the card says *Your AI went ahead with …*. You can still pick another one, and it changes course.

Once you've done what the task needed, tell your AI in the chat: it moves the task along, and the goal goes back to normal by itself.

## Talk with your AI

Under the goal's banner there is a box to write to your AI: type what you want ("use the blue logo", "skip the export task for now") and press **Send**. Your message is kept with the goal's plan. Your AI reads it the next time it updates the plan, which while it works is every few minutes, and does what you asked. It can't read it any sooner: nothing on this page can interrupt or wake up an AI chat. If the chat is closed, your message waits for the next one. Under your message you see where it stands: *sent; your AI reads it at its next update*, *read by your AI*, then your AI's reply. Changed your mind before your AI read it? Press **Take back**. Once it has read or answered it, point at the message and press **Remove** to take it, and its answer, off the page; **Clear all finished messages** does that for every message your AI has read or answered and every question you answered. Your AI is not told, and a question still waiting for your answer can only be answered.

When your AI needs you to choose something, it asks here instead of stopping in the chat. The question shows at the top of the box under **Your AI asks**, with a button for each answer, plus **Something else…** to answer in your own words. Click one and your AI gets your answer at its next update. Your AI keeps working on other tasks meanwhile, and your answer is also kept in the goal's decisions. While a question waits, the goal says **Waiting on you**, like a task waiting on you.

What you've said before stays below, newest first: your messages with your AI's replies, and the answers you gave.

**Message your AI** in the sidebar is the same for the whole project. Its number counts your AI's replies you haven't read yet, and opening the page clears it. When you change the rules, the project context or the ideas, the dashboard tells your AI there too; those notices show as small grey lines, such as *You added idea w1 to the ideas*, so your own messages stand out.

Goals that need you are listed in the order your AI chooses: it puts the one you should check first at the top, in the sidebar and on Home.

What you write here is **kept on this computer only**. It is saved in your project's `.progressor/talk/` folder, which Progressor keeps out of git, so it doesn't end up in your project's history or on GitHub. Your answers to your AI's questions are the exception: each one is also saved as a decision in the goal's plan, which goes into git if you share the plan ([how](faq.md#is-my-plan-private-should-i-commit-the-progressor-folder)).

## Manual tests

Some things only you can test: a permission prompt to allow, a screen to look at. Instead of burying them in its chat summary, your AI adds them to the goal, and they show in a **Manual tests** box under the goal's banner, with *2 to try · 1 works · 1 doesn't work* beside the title. The box is open while something is still to try, and folds away once you've marked everything. Each one says what to try, and the task it is about when your AI gave one.

You cross each one off yourself, with its buttons:

- **✓ Works**: it does what it should.
- **✗ Doesn't work**: asks *What went wrong?*. Type a few words (your AI reads them) and press **Doesn't work, add a task**. The goal gets a new task to do, titled *Fix: …* with your words in its details, and the item says *Added a task for your AI*. If the goal was finished, it's open again.
- **Won't test**: you'd rather skip it.

Press **Undo** on a marked item to take the mark back. If it had added a task that your AI hasn't started, that task is cancelled. Your AI sees your marks the next time it looks at the plan, with the new ones that failed first, and it can't finish the goal while something is still to try, unless you tell it to finish anyway.

**Add a screenshot**, next to the buttons, adds a picture or short recording to a manual test; in the *What went wrong?* box you can also just paste a screenshot. It shows under that manual test, and your AI is told where it is.

### Try them one by one

When manual tests pile up, **Inbox** on Home says how many there are and how old the oldest is (*6 manual tests across 5 goals · the oldest was added 16 days ago*). **Try them one by one**, there, in the sidebar's Inbox and on a goal, shows them one at a time, oldest first across goals: what to try, the goal and task it belongs to, and the same buttons, plus **Skip for now**, which moves it to the end. It says how far you are (*3 of 7*) and sums up what you marked at the end; **Esc** closes it. Your AI is also reminded about untried things once a day, so it can mention them when it next reports, without bringing them up in every reply.

### Manual tests (clearing a pile)

In a project, the sidebar's **Manual tests** lists every untried thing across its goals, the goal that has waited longest first, with how old each is. When there are many, the link turns bold and the page says so. Two buttons clear a pile, each asking first: **Won't test it / all** on a goal marks everything untried in that goal as won't test, and **Close old** does the same for everything untried for more than 30 days, in every goal. A goal that was only waiting on those finishes. Nothing here is required: your AI can try the things itself, and it is told when the pile has grown.

A goal whose tasks are all done, left by a chat that ended, reads as built and waiting on your tests rather than paused. A link such as `http://localhost:23682/?project=<id>` opens that project's Dashboard page.

## Decisions and notes

Under the map, or under the list, a goal shows what your AI decided and what it noticed while working. Your AI writes them as it goes. You can change them too: **Edit** rewords one, **Remove** deletes it after you confirm, and **Dealt with** (or **Open again**) settles a note. Your AI is told at its next update, and each change is in History, so it can be undone.

- **Decisions**: choices made along the way that are worth remembering, such as *"Use email links, not codes, for password resets."* A decision made during a task also shows on that task: its row says *2 decisions*, and opening it lists them.
- **Notes**: things spotted that need dealing with, such as a bug found nearby. A note found while working on a different goal says so: *"Found while working on Let people sign in."* When a note has been dealt with it's crossed out and folded into *notes dealt with*.

A goal with neither shows nothing there. Under the map you can fold the section away by clicking its heading.

## Updated from another project

An AI chat working in one project can record work in another project's plan, for example when it released that other project. Everything it adds or changes there carries a pink **Updated from** tag with the project it came from, such as **Updated from kdeaichat**: on the goal (at the top, and in the sidebar's hover), on each task in the list and its details, and under decisions and notes. Hover the tag: *This was changed by an AI chat working in another project*, and when.

The AI working in this project is told about such changes the next time it looks at the plan. A goal that an AI chat in this project is working on can't be changed from outside, except for adding a note.

## The Show menu

**Show ▾** at the top chooses what you see besides the plan's tasks:

- **Detours** (on): times the AI stepped off the plan, as orange branches with how each ended.
- **Cancelled tasks** (off): tasks the AI decided not to do, crossed out. Click one to see why.
- **File names** (off): the files each task changes, with buttons to open them in your code editor.

Your choices are remembered in your browser.

## Home

Home is the page the dashboard opens on, across every project. On a wide window it has two columns:

- On the left, **Inbox** (questions from your AI, tasks to check, manual tests, failed checks and serious risks, by project) and **Manual tests**: every goal with a manual test to do, the longest waiting first, with **Try them one by one**.
- On the right, **Active sessions** (what your AI is on, with its current task), **This week** (the tasks finished on each of the last seven days, beside the week before, and the busiest projects) and **Coming up** (the next milestones across your projects, soonest first, with *Due in 6 days*, *Due today* or *3 days late*; click one to open that project's Milestones). Coming up is left out while no project has milestones.

Below them come Waiting on others, a card for each project, and the Dashboard numbers for all of them. On a narrow window everything is in one column. Settings › Home page can hide any part except Inbox.

**The order of your projects.** The sidebar's list, Inbox, the project cards and the project switcher show the projects used last at the top: a project counts as used when its plan changes or when you open it on this dashboard. The three dots beside **Projects** in the sidebar sort them by **Name** or **Needs you first** instead, and hold **Add a group**. Dragging a project to another place keeps **My own order**.

Home shows its frame at once and each part fills in as its answer comes. The dashboard works Home's answers out in the background as soon as it starts, so the first visit finds them ready, and again only for a project whose plan changed.

## Your goals

The sidebar lists **Your goals** for the project, in the order they'll be done, each with a progress bar and its status. Click one to see its map. Your AI can have several goals in progress at once, and each shows its own status.

Above the list, once your AI has estimated some tasks or you've set a subagent limit, a **⏱ schedule** line says what's going on and how long it should take: *Now: 2 subagents busy, at most 2 at once · Next: Memory export, then Translations · Phase 8 done in about 1 h (3 tasks not estimated) · all goals done in about 4 h*. It's a rough guide, worked out from the AI's estimates, the order of your goals and how many tasks may run at once (your subagent limit, or else as many as run now). Tasks without an estimate are left out of the times and counted instead. A task's details show its estimate next to how long it took.

A task your AI handed to a subagent can also show *Subagent: Sonnet · branch feat/export · folder …*, and a task marked Checked can show *Checked: 715 passed, live send OK*: what your AI looked at before calling it checked. Both appear under the task's summary in the list and in its details.

A goal that finishes turns green and gets a green dot until you've looked at it; then it moves to **Finished** at the bottom. Right-click a goal to hide it from the list (the plan keeps it), or to move a finished one along without opening it.

If you use Progressor in several projects, click the project name at the top of the sidebar to switch, or pick **🗂 All projects** for an overview of every project at once.

## Statistics for every project

**Statistics**, in the sidebar under **For every project** (`#/statistics`), shows what a project's own Dashboard shows, added up across every project on the dashboard: tasks done, time worked, goals finished, detours, tasks finished each day for two weeks, how the estimates held up (each project weighed by the tasks it looked at), how the detours ended, and the five longest tasks (each with its project; a click opens that goal). Below is **Each project**, a table with a line per project: tasks done, tasks to go, time worked, tasks finished in the last two weeks and detours. A click on a column heading sorts by it (a second click flips the order; your choice is kept in this browser), and a project's name opens its own Dashboard. The numbers are worked out once per project and range and kept until its plan changes, so the page opens at once however many projects there are. The table also has **AI tokens** (what the hooks counted; hover for the money when prices are set) and **Last 12 weeks**, a small line of tasks finished each week.

Both Statistics pages share the richer numbers below (see "Time range, charts and pace").

## Rules and notes for every project

Three pages in the sidebar under **For every project** (below Home and Settings) hold what your AI should remember in every project and anywhere it uses Progressor on this computer, even in a folder with no plan yet:

- **Global rules**, such as *Never push to GitHub without asking me*. **+ Add a Global rule**, **Edit**, **Remove** and **Must never be broken** work as on Project context.
- **About this computer**: facts about your setup, such as the operating system, the tools installed, where tests and CI run, and the hardware.
- **About me** (*About me and how I work*): your preferences, such as how to explain things and what to ask you first.

Your AI gets them when it connects to Progressor (every rule that must never be broken, up to ten others, then *and N more*), again with every status check, before a project's own rules, and puts them in each subagent's brief. Your AI keeps them too: tell it a rule holds *"in all my projects"* and it saves it here; it changes the two About texts only when you ask it to. They are kept once for your user, in `global.json` beside the list of projects, not in any project's `.progressor/` folder.

## Project context

**📌 Project context**, above Your goals, opens the project's one page of rules and background: the rules you've given your AI, then what the project is, key facts and choices that hold for the whole project. Your AI writes it and reads all of it at the start of every conversation. Rules you've said must never be broken come first, each marked with a **Must** label. The rule that holds your subagent limit says so: *At most 2 subagents at once*. You can change it yourself: **+ Add a rule**, **Edit** and **Remove** on each rule, and **Edit** on About this project. Your AI is told about each change at its next update.

## Pop-ups when a goal is finished

Turn on **Pop up when a goal is finished** in Settings and the dashboard shows a desktop pop-up (bottom-right on Windows) whenever your AI finishes a goal in any of your projects. The first time, your browser asks whether the page may show notifications: say Allow. It works while a dashboard tab is open, even in the background or behind other windows; with every tab closed, nothing pops up. Click the pop-up to open the goal. If you said Block by mistake, allow notifications for `localhost` in your browser's site settings and turn the switch on again. The switch is kept in this browser.

## Highlights

Wherever the dashboard shows your AI's words, such as manual tests, tasks, notes and messages, it picks out what to look at: things to click or type in "quotes" (a chip, like a button), menu paths such as Settings › Notifications (underlined), file names such as start.ps1 (in a typewriter font) and code in `backticks`. It finds them by itself, so nothing changes in how your AI writes. In the Light theme (the one the dashboard starts in) each kind has its own colour; Dark keeps to black and grey. Hover one to see what kind it is.

## Hotfixes

**Hotfixes** in the sidebar lists this project's urgent bugs, open ones first, and adds a new one: a bug in your project to fix before anything else, such as one your own customers ran into. Paste the report as it was written, give it a short name if you like (the report's first line otherwise), and press **Add hotfix**. It goes to the top of your goals with a **Hotfix** tag, and its page shows the report. Your AI is told at once; see [Hotfixes](using.md#hotfixes).

## Ideas

**Ideas** in the sidebar is for what you want from the project as a whole, in your own words: not goals or tasks, just ideas, such as *People can use it on their phone*. Type one in the box at the top and press **Add idea**. Each idea has **Edit** and **Remove**, and a tick box for when you have what you wished for; ticked-off ideas move down to **You have these**, and unticking puts one back. Only you change the ideas. Your AI reads it at every status check, is told about each change, and may suggest goals from it, but it never edits it.

## Notes

Off until you switch on **Tagged notes** in Settings › Features. **Notes** in the sidebar then lists the project's important points, newest first and numbered, with their tags at the side. Your AI keeps them. Tasks and decisions can carry the same tags: they show as small labels on a Goal's page, and choosing a tag lists them under the notes, marked Task or Decision. Click tags to see only their notes, or search the words, your own words, the tags and goal names. **Tags** folds the tag list away, and your browser remembers it. When a newer note replaces an older one, the older is hidden; **Show replaced notes** lists it again, struck through. **Add a note**, **Edit** and **Remove** are there if you want them; your AI is told about each change.

With **Rules by topic** also on (it needs Tagged notes), rules your AI tagged are named by topic at the start of a chat and opened when needed. Hard rules are always shown in full.

## Active sessions

Under a project's links in the sidebar, **Active sessions** lists the AI chats working on that project at this moment: since when, the goals each holds (click one to open it) and the task it is on, which is gently highlighted. It also says how many subagents are at work, against the project's subagent limit when it has one (*1 subagent at work of at most 1*). Tasks a subagent works on together count as one subagent. When more subagents work than the limit allows, the box gets a heavy border and your AI is reminded on every message until one comes back. A chat drops off the list about a minute after it closes. The box is hidden while nothing is working.

## Waiting on others

Some tasks wait on someone other than you: a team member, a lawyer, a payments provider. Your AI marks such a task as waiting on that person, with what they need to do, and keeps the people in `.progressor/people.md` (you never have to set them up). On a goal's tasks, that task reads *Waiting on Priya: Sign and send back the contract*, and its mark is a dotted grey ring with three dots, unlike the filled mark of a task waiting on you.

A **Waiting on others** section lists these tasks grouped by person, with the person's role, each task's goal (click it to open the goal) and what they need to do. It shows on Home, for every project, and on a project's **Dashboard** page, for that project, apart from Inbox. These tasks do not make a goal show under Inbox, because nothing is waiting on you. The section is hidden when nobody holds anything.

**How long tasks waited.** Your AI never has to record this: it comes from marking a task as waiting on you or waiting on someone (try naming *CI* when a task waits on a CI run). Each time the task stops waiting, or starts waiting on someone else, the stretch is kept on the task. Open a task to see them (*Waited on CI for 45 m*; a stretch still going reads *Waiting on CI for 45 m so far*). Under a goal's title, one grey line adds them up by who, for example *Waited: 3 h 50 m on CI (1 h 10 m today), 20 m on the Developer*, so "how long did we wait on CI today" is one look. The line is hidden when nothing has waited. This is only a record: a task's time spent is counted as before.

## What goals cost

How many tokens your AI used on each goal shows on the project's **Statistics** page, not on the goal's own page. Your AI's hooks count them by themselves as it works: they read the chat's own record of each reply and add it to the goal and task the chat was working on. Its **What goals cost** section lists the goals that used most, and what a finished task cost on average. To see money too, put your AI's prices in **Settings**, under **What goals cost** (dollars per million tokens it reads and writes); reading what it read before is cheaper, so it counts at a tenth. The counts stay on this computer, in `.progressor/cost/`, which git ignores. The hook that counts the end of each reply comes with `progressor-mcp init`; without it, a reply is counted at your next message.

## AI usage

How much AI you use across every AI app on your computer, by day, app, folder and model, with a choice of this month, the last 30 days or all time. Progressor reads each app's own logs where the app keeps them, so there is nothing to set up: Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Amp, Droid, Cline, Kilo, Qwen and pi-agent. An app that is not installed is simply absent. Nothing leaves your computer. Money is an estimate: where an app records what a reply cost, that is used; otherwise the tokens are priced from published prices, and a model with no known price (a free one, say) shows its tokens with no money. A goal's own tokens, on its page, count Claude Code only.

Where each app keeps its logs, how a reply's tokens are read and how repeats are dropped follow [ccusage](https://github.com/ryoppippi/ccusage) (MIT licence, Copyright (c) ryoppippi and contributors), and the model prices are the ones ccusage uses. Progressor does not run or include ccusage; `node scripts/compare-usage.mjs` (with `CCUSAGE` pointing at a ccusage program) checks each app's totals against it.

## Release checklist

**Release checklist** in the sidebar answers *can this project ship?* It starts with one line, such as *Not ready yet: 3 tasks for the AI, 2 things for you, 1 serious risk*, or *Ready to release: nothing is left* in a filled box. Under it, it says which goals it counts, then lists what is left by who it waits on: **For you** (manual tests, questions and tasks waiting on you), **For your AI** (tasks still to build or finish), **Waiting on others** (grouped by person) and **Serious risks** that nothing is reducing. Click a goal's name to open it.

You never have to set it up. Your AI marks the goals a launch needs as it learns them. While none is marked, every open goal counts; once a release is planned, the release and the goals it ships count, with any goal marked for launch. Open hotfixes always count. Ask your AI *are we ready?* and it answers from the same summary.

## Milestones

**Milestones** in the sidebar shows where the project was meant to go beside where it really went. A milestone is a bigger piece of work above your goals, such as *First public release*: it has a reason, a target date and the goals under it. Your AI plans the milestones itself once the project's direction is clear and keeps them up to date; you only read the page.

Each milestone is a card with two columns. **Planned** is the milestone as first made: the day it was planned, its target date and its goals. **Actual** is what happened: the day it was reached (or when it is expected, from the estimates), its goals now with their states, goals *Added later*, goals taken out or *Cancelled*, and how many detours were taken on the way. The card's top line says how far it drifted from the plan, such as *9 days late* or *Running 2 days early*; a late milestone has a heavier border. The milestone being worked towards now is ringed and gently pulses, and a milestone added after the first plan is marked *Added after the first plan*.

On the day a milestone is added it is still being planned, so your AI can change it freely. After that the first plan is kept: when your AI moves the target date or changes the goals, the change is recorded with the reason, and you can read them under **What changed and why**.

## Risks

**Risks** in the sidebar lists what could go wrong in this project, such as *Plan files swept into commits*. Your AI adds risks as it notices them while it works and keeps each one up to date; you never have to fill it in. If you notice one yourself, tell your AI *Add this risk to Progressor:* and what could go wrong, or click **Add a risk** on the page (what could go wrong, how likely, how bad and, if you know, what would reduce it); your AI is told about it and links or plans a goal that reduces it. Each risk shows how likely it is (Unlikely, Possible or Likely) and how bad it would be (Minor, Serious or Severe), in words and as a small three-by-three grid with one square filled in: further right is likelier, higher up is worse. It also shows what would reduce it, who looks after it, and the goals that reduce it, each one a link to that goal with its state (such as *Finished*). Open risks come first, the worst at the top; risks your AI has reduced or closed are folded away under **Reduced and closed**.

When a risk is serious (likely and severe enough to score 6 or more out of 9) and no goal that reduces it is still going (none linked, or every linked goal is finished or cancelled), it also shows in **Inbox**, on Home and in the sidebar, as *A serious risk has nothing reducing it*. Open it to see the Risks page; it leaves Inbox once your AI links a goal that is still open, or marks the risk reduced or closed.

## Dashboard

**Dashboard** in the sidebar (called Statistics before 1.3.0; old links still open it) works out a few numbers from the project's plan:

- **At the top:** tasks done, the time worked on them, goals finished and detours. **Time worked** counts only the time when work was going on: time inside the tasks (overlapping tasks, such as a subagent's and your AI's, count once) that is near a reply from your AI or a change to the plan. A gap of more than 20 minutes with nothing going on, such as a night, a weekend or a task waiting on you, is left out. Your AI's reply times are read from its chats (in Claude Code); chats Claude has already deleted, usually after about 30 days, can't be read, so older work counts only from the plan's changes and may show less than it took.
- **Each day:** a bar for each day of the time range picked below (a year at most for all time; Home keeps its last-two-weeks chart). The **Show** picker above it chooses what a bar stands for: **Tasks finished**, **Goals finished**, **Time worked** (minutes of work going on, counted as in the calendar) or **Tokens used** (all kinds, from the token book). Your browser remembers the choice; it works on every project's Dashboard and on the all-projects Statistics page. Hover a bar for its day and number: one tooltip, and the bar keeps its size. Today's bar is striped. Tokens are kept by day from 1.6.0 on; earlier days are read back once from the chats still on this computer, so a day whose chat has been deleted shows none.
- **Estimates:** how long recent tasks took against what your AI estimated, such as *Tasks have taken about 1.4× as long as estimated*, worked out from the last finished tasks (20 unless changed in Settings); the schedule allows for the same figure. Below it, how many of the finished tasks that have an estimate and a recorded time were done within their estimate, such as *Of all 12 finished tasks with an estimate and a recorded time, 8 were done within their estimate.*
- **Detours:** how often the work stepped off the plan, how those detours ended, and how many tasks were added after one or cancelled.
- **Longest tasks**, and **Each goal** with **Sort by**: newest first (the usual), oldest first, longest time spent, most over its estimate, most detours, or A to Z. The heading says which, your browser remembers it, and a long list scrolls in its own box. Click a goal to open it.

### Time range, charts and pace

- **Time range:** a **7 days / 30 days / 90 days / All time** picker above the tiles (your choice is kept in this browser). Tasks done, Time worked and Goals finished show the period's number and its change against the period before (for example *up 30% on the 30 days before*); with All time there is nothing to compare. Detours stay all-time.
- **Tasks finished each week:** 12 columns, Monday to Sunday, the last one this week so far. On the all-projects page each column is stacked by project (the four busiest get their own shade and pattern, the rest share *Other projects*); hover a column for the counts.
- **Days with work:** a calendar of the last 26 weeks, one square a day, Monday at the top; the darker, the longer work was going on, and a day with only finished tasks is the lightest shade. Today has a bold edge.
- **When in the day work happens:** minutes of work in each hour of the day over the range, with a line saying which part of the day is busiest.
- **Estimates as a picture:** finished tasks in the range in five buckets (*much faster* under half the estimate, *faster*, *about right* within a quarter either way, *slower*, *much slower* over double), and a line of how far off the estimates were each week (weeks with at least 2 finished tasks).
- **Pace and cost:** the typical time from a goal's first task starting to its last finishing (calendar time, nights included), the slowest goal, time tasks waited on you and on others (CI, providers, people), and the AI tokens counted by the hooks (all time, since they started counting).
- The charts use greys in Dark, so series differ by shade, pattern and label; Light uses colour. Every chart has a plain line under it saying what it shows, and hovering a bar or square says its numbers. A dashboard served by an older running version simply leaves the new parts out.

**Since you last looked** is the first card on the project's Dashboard page. Its top line says what your AI did since you last opened this page, for example *Since you last looked (2 days ago): 7 tasks finished, goal Login finished, 1 question waiting for you, 2 manual tests*; if there is nothing, it says *Nothing new since you last looked.* Below it is the feed of what happened, newest first and grouped by day: who did it (your AI, or you on the dashboard), what (*finished task t3 Fix callback*, *finished goal Login*, *added a decision*, *asked you a question*, *added a manual test*, and your own answers and tries), which goal, and when. Anything your AI did since your last look is marked **New**. The feed is worked out from the dates the plan already keeps, so it needs nothing from you and works even with History turned off. When you opened the page last is kept in this browser, per project, and moves on when you leave the page; the first time, nothing is marked New. The digest is not sent to your phone.

**Home** has the same numbers added up across all your projects, with a line per project; its **Dashboard** link opens that project's page.

The **Health check** card shows what your AI's last look over the plan fixed and what is left to look at, with **Check now** to run it again.

Tasks finished before Progressor kept finish times count on the day they last changed, and tasks without a time or an estimate are left out of the comparison, never guessed.

## Calendar

**Calendar** in the sidebar shows the project by date, by **Month**, **Week**, **Day** or as a **List**, with **Today** and the arrows to move about (or the keys T, M, W, D, L and the arrow keys). It fills itself as your AI works: tasks finished, goals added and finished, releases, hotfixes, your manual tests and handoffs. Ahead of today it shows the tasks planned next, when each open goal should be done (from the estimates), and when goals that come back are due. Click an event to see it, with **Open the goal**; click a date, or **+3 more**, to see that whole day. The coloured labels above it show or hide each kind.

## History

**History** in the sidebar lists every change to the plan, newest first: who made it (your AI or you), when, and what it changed. Open one to see the lines added and removed. **Go back to before this** undoes that change and every one after it, after you confirm; going back is itself a change you can undo the same way. Messages with your AI are never changed.

## Handoffs

**Handoffs** in the sidebar holds the write-ups your AI saved for whoever picks the work up next: what was done, the decisions, what is left open and what comes next. Pick one on the left to read it; **Copy** copies it to paste anywhere. Your AI writes one after each release by itself. **Ask for a handoff**, at the top, asks it for one between two dates or for the last few commits; it writes it at its next update and it shows up here.

## Goals that come back

On **Project context**, **Goals that come back** lists the goals your AI set to repeat, such as a weekly dependency check: how often, when next, and a link to the latest one. A fresh goal is added by itself when one is due, never while the last one is still open. **Pause** stops it for now, **Let it carry on** starts it again, and **Stop** ends it for good (the goals it made stay).

## Phone notifications

In **Settings → Notifications → Phone notifications**, turn on **Send me messages on my phone**, install the free ntfy app on your phone, and pick one:

- **Use the default (recommended):** the free ntfy.sh service with a private address Progressor made for you. **Copy** the address (it says *Copied*), or **Open** it, and subscribe to it in the ntfy app. **Make a new private address** gives you a new one, after you confirm; your phone then needs to subscribe to the new one.
- **Use my own:** your own ntfy server, a topic you choose (letters, digits, - and _, 3 to 64 of them) and, for a protected topic, a token.

You get a push when your AI asks a question, has something for you to try, finishes a goal, offers ways to go, or a bug report comes in; untick the ones you don't want under **Tell me**. **Send a test** checks it works. Keep the address private: anyone who knows it can read the messages.

## On your phone, tablet or another computer

In **Settings → Phone and network**, turn on **Open this dashboard on my phone, tablet or other computers** (it is off until you do). The dashboard then shows:

- **The address** to open on the other device, such as `http://192.168.1.20:23682/`, marked **Home network**. Your phone or tablet must be on the same network (the same Wi-Fi) as this computer.
- **A QR code.** Scan it with the phone's or tablet's camera: it opens the dashboard and signs the device in. With Tailscale on, a **Home network / Tailscale** switch above it picks which address the QR code opens.
- **A code** such as `K7QM-2XRP`, for a device without a camera: open the address and type it.

A device stays signed in for a year. Everything updates live on every device at once, and every page fits a phone's screen: the menu opens from ☰ at the top left. **Sign every device out (new code)** signs every phone, tablet and other computer out; they sign in again with the new QR code or code. Turn it on only on networks you trust, such as at home: anyone with the code can see and change your plans. How it is kept safe is in [SECURITY.md](../SECURITY.md#the-dashboard-on-your-network).

### On your home screen

There is no phone app to download: the dashboard itself goes on your phone's home screen and opens full screen from its own icon, like an app. On a phone, a banner at the top says **Install Progressor on your phone** with the steps for that phone:

- **iPhone or iPad:** in Safari, tap **Share** (the square with an arrow), then **Add to Home Screen**. In another browser, open the page in Safari first.
- **Android:** in Chrome, tap **⋮** at the top right, then **Install app** or **Add to Home screen**. When Chrome offers it, the banner has an **Install** button that does it in one tap.

On Android, an address that starts with plain `http://` (your home network) adds a home-screen icon that opens the dashboard in Chrome; for the full app install, with its own window, open the dashboard at its Tailscale HTTPS address (below) first. iPhones open it full screen either way. Close the banner with **×** and it stays closed on that phone; it never shows on a computer or once the dashboard is on your home screen. **Settings › Phone and network › Install as an app** has the same steps.

### Away from home, with Tailscale

[Tailscale](https://tailscale.com) is a free app that puts your devices on one private network (a *tailnet*), wherever they are. With Tailscale on this computer and on your phone, the dashboard works away from home too, with nothing else to set up:

- **This computer's Tailscale address**, such as `http://100.101.102.103:23682/`, is in the list, marked **Tailscale: works away from home**.
- **This computer's Tailscale name**, such as `http://my-pc.tail1234.ts.net:23682/`, works too. Only this computer's own name is accepted; any other `.ts.net` name is refused.
- **HTTPS:** run `tailscale serve --bg 23682` on this computer once (use your port if it is not 23682). The page then shows `https://my-pc.tail1234.ts.net/`, and the Tailscale QR code opens that. Until then the page shows that command.

Every device still signs in once, with the QR code or the code, on each address it uses. The dashboard never answers through Tailscale **Funnel**, which would put it on the public internet; if Funnel is on for that address, the page says so. Progressor looks Tailscale up in the background every few minutes while Phone and network is on, so a name or HTTPS address you just set up shows within about half a minute of opening this page.

## Search

The search box at the top (press `/` to jump to it) finds projects, goals and tasks across all your projects as you type. Use the arrow keys and Enter, or click a result to open it.

## Settings

**Settings** has its own page: **Settings** in the sidebar, or the gear at the top right. The gear opens a short menu: a **Light / Dark / System** switch that changes the theme at once, the Features, Notifications and Phone and network pages, and **All settings**. Nothing on it is ever required: Progressor and your AI work fully with the defaults, whether or not you ever open it. It is split into small pages, each quick to scan. On a wide window the list of pages stays on the left and marks the one you are reading, and only the page scrolls; the button above it folds it away to a slim rail so the settings get more room, and your browser remembers which you chose. On a phone the list of pages is a row of buttons at the top that folds away the same way. Each page has its own address, such as `#/settings/sync`; the old addresses `#/settings/devices`, `#/settings/plan` and `#/settings/records` open Phone and network, Goals and History & releases.

- **Features**: a switch for every optional part of Progressor, in two lists. **Pages and AI tools**: History, Handoffs, Milestones, Risks, Release checklist, Calendar, Ideas, Tagged notes, Hotfixes, Talking with your AI, Pictures and reports, AI usage, Shared things and Statistics (the Statistics page and each project's Dashboard). **Background work and reminders**: Health check, Alternatives, Your AI tries Manual tests, Dependencies, Recurring goals, Archive, Pull requests and CI checks, Cost, Update check, Phone notifications, Plan sync and Dashboard on your network. Switching one off hides its pages and menu entries, takes its tools out of what your AI reads, and stops its background work and reminders; nothing is deleted, and switching it on again brings it all back. A feature with its own settings (such as Plan sync) works only while both its switch here and its own setting are on, so the opt-in ones stay off until you set them up. Every feature starts on except Tagged notes; a feature you switch off stays off until you switch it on again or reset to defaults. Two presets set them all at once: **Full** (everything on that starts on; how Progressor starts) and **Lite** (everything off: just the plan itself). A project can have its own switches.
- **Look**: the theme (Light, the default and colourful; Dark, in black, white and greys; or System, which follows your computer); **Motion**: **Full** (loading animations, pages gliding in, spinners on buttons that are sending), **Gentle** (only what says something is happening, slower) or **Off** (a computer set to reduce motion always gets Off); whether finished goals fold away straight away or wait for you to look, and how they are ordered (newest or oldest finished first, by name, or newest added) and grouped (by the day they were added); and whether a goal's tasks show in plan order or under the day each was finished. The same order and grouping are under **Sort** next to Finished in the sidebar, and above a goal's tasks.
- **Notifications**: a desktop pop-up when a goal is finished, [phone notifications](#phone-notifications), and being told about new versions.
- **Phone and network**: [opening the dashboard on your phone, tablet or another computer](#on-your-phone-tablet-or-another-computer).
- **Usage insights**: the opt-in anonymous weekly count, with exactly what it would send.
- **Goals**: goals that wait, goals that come back, ways to go (alternatives), handoffs, other projects, and **Goals held by a closed chat**: how long a goal stays held, with no change to it, by an AI chat the computer can't tell apart from another program (24 hours unless you change it).
- **Estimates & cost**: how many finished tasks the estimates learn from, and your AI's prices for **What goals cost**.
- **Checks**: commits and tests on finished tasks, the Health check, and pull requests and checks.
- **GitHub** (optional): Progressor uses GitHub for pull requests and checks on your goals, and for [plan sync](sync.md) if you choose GitHub for it, through GitHub's own tool, `gh`, and its sign-in, so it never sees a password or token. The page shows whether `gh` is installed, whether you are signed in (and as whom), and whether the project's git remote is on GitHub. If something is missing it gives the steps with a Copy button: install it (`winget install --id GitHub.cli` on Windows, `brew install gh` on a Mac, `sudo apt install gh` on Debian or Ubuntu), then run `gh auth login` in a terminal and press **Check again**. It looks only when you open the page. Pull requests and checks link to it.
- **Manual tests**: whether your AI tries the manual tests itself, and after how many days.
- **Sync**: [plan sync](sync.md) through a folder such as Dropbox's, or a private GitHub repository: choosing the folder, its switch, when it last synced and any clashes.
- **Sharing**: [sharing the project's plan with your team](teams.md) through git, or keeping it on this computer.
- **History & releases**: how long the plan's history is kept, when finished goals move to the archive, and which files a release updates.
- **Advanced**: the [port](#the-port), where the dashboard runs (with your AI sessions, or always, in the background), the code editor files open in, bringing back the manual tests you put off, and the Progressor servers running on your computer.
- **About**: support Progressor, **Reset all settings to defaults** (after you confirm), and the note that Progressor is free: there is no paid version or subscription, and anyone selling one is not us.

Every section has **Reset this section**. How the page looks is kept in your browser; settings for how Progressor works are kept on your computer, for all your projects, and a project can have its own. The old `#/stats` address of the Dashboard page still works; Settings is at `#/settings`.

## Help

- **❓ Help**: a short menu. **What's new** is what changed in each version, newest first, with yours marked (a dot on the Help button means there is a version you haven't looked at). It also opens by itself the first time you open the dashboard after an update (not on your very first visit, when the walkthrough comes first); tick **Don't show again** in it to stop that. **Glossary** and **Take the walkthrough** follow, then three links that open GitHub (marked ↗): **Report a problem** and **Suggest an idea** open a form with your Progressor version and system already filled in, and **Progressor on GitHub** opens the project. Your Progressor version is at the bottom.
- **If the page is out of date**, a bar at the bottom says so, with a **Refresh** button: when Progressor was updated after you opened the page, or when the page has been out of touch with Progressor for a minute. It goes away by itself once things are back to normal.
- **The green dot** at the top means the page is live. If it turns orange and says *Reconnecting…*, Progressor has stopped; it comes back by itself once it runs again (`progressor-mcp start`, or the next AI chat that needs it).

---

## For the technically curious

### Choosing the code editor

With **File names** on, clicking a file opens it in VS Code by default. Pick another under **Settings → Advanced → Open files in**, or set it for a project with `PROGRESSOR_EDITOR` in the MCP server's environment:

| `PROGRESSOR_EDITOR` | Opens |
| --- | --- |
| `vscode` (default), `vscode-insiders`, `vscodium`, `cursor`, `windsurf`, `zed` | the file at the line, by its full path |
| `idea` (or `jetbrains`), `webstorm`, `pycharm`, `phpstorm`, `goland`, `rider`, `rubymine`, `clion`, `rustrover` | the file in the open project, through [JetBrains Toolbox](https://www.jetbrains.com/toolbox-app/) |
| a URL template, such as `myeditor://open?file={path}&line={line}` | anything else: `{path}` is the full path, `{relPath}` the path inside the project, `{project}` the folder name and `{line}` the line |

### One dashboard for every project

Every Progressor server adds its project folder to a list for your user, `~/.progressor/projects.json` (`PROGRESSOR_REGISTRY` points it elsewhere). Whichever Progressor holds the port serves every project on that list; if it ends, the next one to start takes over. Projects whose folder has gone are not shown. To take a project off the dashboard, point at it in Home's sidebar and press **×**: it is removed from the list and hidden from Workspace scans (`hidden.json` beside the list) until a Progressor server starts in it again. Its folder and plan stay as they are.

The dashboard listens only on your own computer (`127.0.0.1`, and `::1` where there is IPv6), unless [Phone and network](#on-your-phone-tablet-or-another-computer) is on, which adds this computer's network addresses for signed-in devices; on port 23682 (`PROGRESSOR_PORT` changes it). If that port is taken it uses the next free one; the `Dashboard:` line at the end of `get_status` always has the right address. `PROGRESSOR_DASHBOARD=off` runs Progressor without it.

### What the dashboard can change

Only a few things, all from the dashboard's own page: stopping a Progressor server, marking a manual test or adding a screenshot to it, talking with your AI (sending or taking back a message, answering a question), editing the project context (adding, rewording or removing a rule, and rewriting About this project), editing the rules and notes for every project (Global rules, About this computer, About me), removing a project from the dashboard (never its files), changing the ideas (adding, rewording, ticking off or removing an idea), reporting a bug as a hotfix, and (with Tagged notes on) adding, rewording or removing a note; your AI is told about each change. Each is a `POST` that needs a custom header and the page's own `Origin`, which another website cannot send, and the dashboard answers only requests addressed to localhost (or, with Phone and network on, from a signed-in device on the network, whose changes must come from the page served on that same address). A mark, message, answer or note is written through the same code as your AI's tools, while holding the plan's lock, so it can't collide with your AI writing at the same time. The request format is in the [reference](reference.md#the-dashboards-write-endpoint).

### Running Progressor

Progressor is one small process on your computer: it serves this dashboard and every AI app's connection (`http://localhost:23682/mcp`), for every project at once. Start it with:

```bash
progressor-mcp start --at-login
```

It starts now and every time you log in, with no AI app open, and without admin rights: from a script in your Startup folder on Windows, a LaunchAgent on macOS, and a systemd user service on Linux (or an autostart entry where there's no systemd). Choosing **Always, in the background** under **Settings → Advanced → Where the dashboard runs** does the same. Its output goes to `~/.progressor/daemon.log`. When you update Progressor, the newer version takes over and the process moves to it by itself.

| Command | What it does |
| --- | --- |
| `progressor-mcp start` | Runs it in this terminal, with its messages shown, until you press Ctrl+C. |
| `progressor-mcp start --background` | Runs it in a process of its own, until you log out or stop it. |
| `progressor-mcp start --at-login` | Starts it at every login, and now. |
| `progressor-mcp status` | Says whether it runs, its address, version, memory (its own memory, as Task Manager or your system monitor counts it) and how many AI chats are connected. |
| `progressor-mcp stop` | Stops it. |
| `progressor-mcp stop --at-login` | Stops starting it at login, and stops it. |

`progressor-mcp daemon start`, `stop`, `status`, `install` and `uninstall` are the older names for the same commands and still work.

If it isn't running, the first AI chat that needs Progressor starts it in the background, so nothing breaks; it then runs until you log out. Choosing **With your AI sessions** in Settings does the same as `stop --at-login`.

Switching in Settings takes up to about 20 seconds. The section says so and shows a spinner while it works; the page may lose touch for a moment (it says *Reconnecting…*), then it says when it's done. Afterwards the section says who serves the page and how many AI chats are connected. With two dozen projects it uses about 35 MB on Windows with no AI chat, and about 48 MB with two chats once it has settled, as Task Manager counts it (its own, private memory). While you use the dashboard it uses up to about 60 MB for a few minutes, and its heap is capped at 64 MB.

### The port

Progressor answers on one port, 23682, for the dashboard and every AI app. A computer that had Progressor before 1.7 stays on 4747. To change it, open **Settings › Advanced › Port**, or run `progressor-mcp port 25000`.

- The change works at once, without a restart, and the page opens at the new address looking the same.
- Your AI apps keep working. Their settings still name the old port, so Progressor answers there too for as long as one of them does. **Move them to port …** (or `progressor-mcp port --move`) puts the new port in those settings, and the old port is free once Progressor has restarted.
- The same goes for a project that was set up on another computer: git carries its `.mcp.json`, and Progressor answers on the port it names, unless another program uses that port.
- Phones, tablets, bookmarks and `tailscale serve` need the new address.
- With `PROGRESSOR_PORT` set, that is the port, and Settings can't change it.

### The dashboard without an AI running

To open the dashboard on all the projects in a folder, with no AI app open:

```bash
progressor-mcp dashboard C:\Projects
```

Progressor looks through that folder and its subfolders (5 levels deep, skipping `node_modules`, `.git`, build output and hidden folders) for projects with a plan, and opens an overview of them. Nothing is created or changed. The folder is remembered in `~/.progressor/workspaces.json`, so its projects keep showing later; `progressor-mcp dashboard --forget <folder>` stops that, and `--no-open` prints the address without opening the browser.

### Memory and what is running

**Settings → Memory** shows how much memory Progressor uses, against its budget of 50 MB. The dashboard and every AI chat share that one process. Apps that can't connect by address, such as Claude Desktop, start a small connector of about 17 MB for each connection; those are listed separately. The Help menu shows the number too.

Below it is what is running: Progressor itself, with the AI chats connected to it listed under it. Those chats have no process of their own. A `progressor-mcp dashboard` command, or an app that started a Progressor of its own, gets its own entry. Each shows its memory and when it started, and each chat the goals it's working on (a chat can work on several at once). **Stop** ends a process after you confirm; its chats lose Progressor until it starts again. If another one is running, it takes the dashboard over within a few seconds.
