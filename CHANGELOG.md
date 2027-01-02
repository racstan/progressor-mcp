# Changelog

All notable changes to progressor-mcp. Each release is a Goal on Progressor's own plan, which is kept on the maintainer's computer; from 0.2.0 on, one release bundles several finished Goals.

## Unreleased

### Fixed

- **The dashboard could get stuck on "Loading…"** with large plans: every open page had Progressor read the whole plan of each connected project every 5 seconds. It now reads a plan again only when it changed, and only while the list of chats is on screen.
- **Settings › Memory** listed every AI chat and app connector as a running server, so one Progressor looked like many. It now shows the one process, with its chats listed under it.
- Rules were printed a second time by `get_status` when a chat's connection had been made again (after a long pause) following the hook that had just given them, and in every reply where the hooks were set up the older way.

### Added

- **Recently used projects first.** Home, its sidebar and the project switcher now list the projects you or your AI used last at the top, instead of by name. The three dots beside **Projects** hold the other orders (Name, Needs you first) and **Add a group**, which used to be a button of its own. Dragging a project gives the list your own order.
- **Tagged notes and search** (off until you switch it on in Settings › Features). Your AI keeps important points under tags, with no goal needed, and keeps your own words apart from its own. Each chat starts with one line of tags and counts, and the new `find_notes` tool opens a tag or searches notes, decisions and rules across every goal, finished ones too. A Notes page lists them, with search and optional add, edit and remove. With the switch off, nothing changes.
- **Tags on Tasks and decisions** (part of Tagged notes). Your AI files a Task or a decision under the same tags, so everything tagged one way is a single question. Goal pages and the Notes page show them.
- **A note that replaces an older one** (part of Tagged notes). The older note is kept and linked both ways, but left out of searches, counts and the Notes page unless you ask to see it.
- **Rules by topic** (a second switch, off until you turn it on; needs Tagged notes). Your AI tags rules; a chat then starts with the hard rules, the untagged ones and one line naming the other topics, and opens a topic when it needs it. Subagent briefs still hold every rule.

### Changed

- **A feature that is off is gone from view.** Switching a feature off in Settings › Features now hides its settings too, along with its pages, menu entries and AI tools. Only its switch stays; switching it on brings everything back.
- **Fewer Settings pages.** The 18 pages are now 8: Look, Features, Goals, Checks & history, Notifications, Connections, Advanced and About. Every setting is still there, and old addresses open the right section.
- **Ideas, Hotfixes and the Release checklist start off for new users**, with a **Standard** preset for that. If you already had Progressor, nothing is switched off.
- **Settings say less.** Each setting is explained in a line or two; the details are in the docs.
- **Usage insights now arrive**, if you turn them on: anonymous weekly statistics, sent to Progressor's website. Still off by default, and never names, paths or text.
- Project folders that no longer exist, mostly deleted worktrees, are dropped from the remembered list. Folders on a drive that isn't connected are kept.

## 1.6.7 · Sync through Dropbox or any folder, and choose the port

### Added

- **Sync your plans through any folder, such as Dropbox.** In Settings › Sync, pick a folder that Dropbox, OneDrive, MEGA, Proton Drive, Syncthing or the like keeps on your computers, and every project's plan is the same on each of them: no GitHub, git or sign-in in Progressor. Or `progressor-mcp sync folder`. Plans move over from GitHub by themselves, and GitHub still works as before.
- **Choose the port.** Settings › Advanced › Port, or `progressor-mcp port 25000`, changes the port Progressor answers on, at once and without a restart. AI apps set up with the old address keep working, because Progressor goes on answering there while any of them needs it; one button moves them all to the new address.

### Changed

- **A new default port, 23682**, on computers new to Progressor. A computer that already has it stays on 4747 until you change it. A project set up on a computer with another port works too: Progressor answers on the port its settings name.

### Fixed

- **A short network drop is no longer "Offline".** GitHub sync tries once more first, and says why it failed.
- **Three or more computers no longer double a task** whose number was changed on one of them while syncing.

## 1.6.6 · Plan sync you can trust

### Fixed

- **Plan sync no longer loses plans.** A sync used to delete a plan on every computer when its files went missing on one, or when the plans repository was emptied or replaced; it now puts the plan back. A project taken out of sync and put back no longer overwrites newer changes with its old plan. Two new Tasks that got the same number on two computers are both kept. Turning on *Sync messages and screenshots* later no longer deletes the ones shared before.
- **A second computer gets its plans.** A project whose folder has no plan yet was skipped, so nothing ever arrived. Its plan now comes in by itself when the folder's GitHub address matches.
- **Archived goals, reports and handoffs sync too.** A goal that was archived on one computer used to disappear on the other.
- **Projects are recognised by any GitHub address**, not only the remote called `origin`. A plan kept under the folder's name moves to the address by itself, and two unrelated projects whose folders have the same name no longer share a plan.
- **Refused by GitHub is no longer shown as offline.** It now says to sign in, and how.

### Added

- **Choose how clashes are settled**, the same on all your computers: the newest change wins, one main computer wins, or both are kept. The main computer wins only the clashing item; everything else is still merged. In Settings › Sync, or `progressor-mcp sync clashes`.
- **Use this one instead.** Bring back the version that lost a clash, and swap back again, with a button in Settings › Sync or `progressor-mcp sync use <id>`.
- **Two different goals with one name** added on two computers are both kept; one gets a new ID, such as `login-2`.
- **Undo for a sync.** What a sync changes in a plan is noted on its History page first, so it can be taken back. When more than half of a plan's goals (three or more) go missing at once, they are put back instead of removed everywhere. Every clash is kept in `sync-clashes.jsonl`, not only the last 50.
- **See what doesn't sync, and why**, in Settings › Sync and with `progressor-mcp sync status`: projects left out, and plans whose project isn't on this computer.

## 1.6.5 · A status and health check you can trust

### Fixed

- **The status no longer contradicts itself.** With the last Task under way, your AI was told that nothing comes next because every Task is done or dropped. It now says nothing comes after the current Task, and asks for the Goal to be completed only when every Task really is finished. A Task past its estimate no longer reads as "no work left" on the schedule.
- **Fewer false "the work may already be done" findings.** The Health check used to say so when any commit touched any of a Task's files. It now takes one commit that changed most of them and is largely about them (not one line in a shared list), and leaves out commits recorded as another Task's work.
- **A shorter Health check.** Finished Tasks without commits or tests are one line per Goal, with a count and a few IDs, below the findings that need action. Small fixes are asked about for a week only.
- **No pointers to switched-off tools.** With a feature off, tool descriptions, instructions and hints no longer name its tools. Switching off Talking with your AI also stops the hint to offer Alternatives.

## 1.6.4 · See the memory it uses, lighter with big plans, and always the right project

### Added

- **See how much memory Progressor uses.** **Settings › Memory** shows it against the 50 MB budget, with the connectors that apps such as Claude Desktop start listed separately. The Help menu shows the number too.

### Fixed

- **The folder you have open comes first.** `PROGRESSOR_ROOT`, the folder set in an app's MCP settings, used to win over the project open in the app. It is now used only when no project folder is open.
- **Claude Desktop's Code tab no longer gets another project's plan.** Its chats share one connection, which was tied to the folder set for Claude Desktop. Now Progressor asks the AI to name the chat's own folder, and a chat's own changes are no longer reported back to it as made from elsewhere.
- **A folder with no plan says so** and says how to start one.
- **A project's own subagent limit replaces the global one**, higher or lower. The lowest used to win, so a project that allowed 2 was warned at 2.
- **Adding a risk on the Risks page** no longer sends the form as soon as you pick how likely or how bad it is.
- **Each subagent is counted once**, also when the app changed the name of the branch it was given.
- **Less memory with a big plan.** With 4 chats on projects of 190 goals each, the shared process settles at about 49 MB, down from about 65. Every chat kept its own copy of the archive of finished goals, and freed memory was not given back to the computer.

## 1.6.3 · Your AI sees everything, a sync that never loses a change, and the phone dashboard

### On your phone

- **The dashboard is the phone app.** The Android and iPhone apps are gone: they could not be installed without a paid Apple account or sideloading. Instead, the dashboard goes on your phone's home screen and opens full screen from its own icon.
- **An install banner on phones.** Open the dashboard on a phone and a banner at the top says *Install Progressor on your phone*, with the steps for that phone (iPhone: Safari's Share › Add to Home Screen; Android: Chrome's ⋮ › Install app or Add to Home screen), and a one-tap **Install** button when Android offers it. Close it and it stays closed; it never shows on a computer or once installed.
- **The desktop app stays** for Windows, macOS and Linux.

### Fixed

- **Your AI sees everything Progressor tells it.** In 1.6.2, Claude Code showed the AI only a short structured copy of eight tools' answers, so the rules, the warnings and your new messages could go unseen. Tools now answer with their full text alone.
- **Plan sync never loses a change.** A Task added while a sync was under way could be overwritten, and a sync that stopped halfway could later undo what another computer had changed.
- **No more pauses during sync.** Every chat waited while git was run for each project; the addresses are now read from the projects' own files.
- **Chats act on the right project.** A chat Claude starts in one of its spare folders is moved to its project as soon as the app names it, and those folders no longer show up on the dashboard.
- **Plan sync no longer runs without end** on a computer whose home folder was listed as a project; the home folder is never listed now.
- **Home opens at once** after a while away, and **AI usage** shows what is counted so far while it reads the newest logs.
- **Other websites can't show the dashboard inside their own page.**

## 1.6.2 · A Board for every project, one light process, and apps for your desktop and phone

Plans made with earlier versions keep working as they are. Run `npx progressor-mcp init` once in each project (or press **Set up** on the dashboard) so your AI apps move to the one shared process, then restart your AI's app.

The words on the dashboard and in what your AI is told now follow the words most tools use: **Task** (was step), **Detour** (was side trip), **Done when**, **Inbox** (was Needs you), **Manual tests** (was things to try), **Project context**, **Project rules** and **Global rules**, **Subagent** (was helper), **Release checklist** (was Ready to launch?) and **Ideas**. The Glossary lists each old word.

### Where the work is

- **A project opens on its Board.** Its Tasks sit in columns, with an **Inbox** column for what waits on you, and its numbers move to **Statistics**. Each column keeps its size and scrolls on its own.
- **A calm Inbox.** Questions come first, and manual tests are folded by project, with older projects under their own heading. A goal's page keeps a big Inbox at the top.
- **Manual tests get a priority.** Mark one high or low, or **Try now** to bring it to the top. Your AI tries waiting manual tests by itself after a few days (Settings › Manual tests, on by default, 3 days), and leaves only what truly needs you.
- **What's stuck.** One page lists every project's waits: your Tasks, questions, manual tests, other people, blocked goals, failed checks and chats that ended holding a goal.
- **What to check.** A finished goal says where to look to see the change, and decisions show on their Task.
- **Restore points.** Go back to when it worked, and forward again. Saving before going back keeps every file.
- **Archive finished goals.** Old finished goals move to a yearly archive file by themselves, are still found, and come back when changed.
- **Risks.** Tell your AI *Add this risk to Progressor*, or add one by hand. When a goal is finished and a project has no milestones or risks yet, your AI drafts some.

### Your AI uses fewer tokens and fewer calls

- **Lighter tools.** Tool descriptions are about a third shorter with nothing lost, and hooks no longer start a program on every message.
- **Edit a goal without claiming it first.** Manual tests, decisions, notes and pictures can go on any goal, finished or not. Starting work on a goal nobody holds claims it quietly. Only a goal held by another chat that is still running is refused.
- **Hand a goal to another chat cleanly.** Name the chat (the start of its ID is enough), or reserve the goal for a chat you are about to start, which takes it by its ID. A chat that has been quiet for two hours no longer blocks others, while a chat that keeps using Progressor keeps its goals.
- **Quieter warnings.** Dropped and finished goals never warn, each warning and hint shows once per chat, and moving a goal replies with just its new neighbours.
- **A true subagent count.** Only subagents really at work count against the subagent limit: Tasks marked as with a subagent, and subagent chats working in their own git worktree. Other open chats never do, and the warning names each subagent.
- **Fewer calls.** Recording a finished goal takes its manual tests and what to check in the same call, and every tool that takes manual tests calls them `hand_tests`.
- **The hard rules always reach your AI**, first, whatever else is cut to fit.
- **Changing a Global rule tells every running AI**, once.

### One light process

- **One process for every chat.** The dashboard serves every AI chat at one address, so Progressor as a whole uses about 50 MB however many chats are open. Hooks post to it instead of starting Node each time.
- **Runs on its own.** `progressor-mcp start` starts it in the background (and at login if you like), `status` says how it is doing, and `stop` stops it. `progressor-mcp uninstall` removes it cleanly.
- **Fewer dropped connections.** Idle connections stay open longer, so a call no longer fails now and then with ECONNRESET, and the older relay retries once by itself.
- **Project folders stay free.** Only projects in use are watched live, so Windows lets you rename, move or delete the others while Progressor runs.
- **Safe settings and plans.** A damaged settings or plan file is kept aside and never reset, and older plans are upgraded.

### Apps and devices

- **A desktop app.** An optional app for Windows, macOS and Linux opens the dashboard in its own window, with a tray icon, start at login and native notifications. It starts Progressor if it isn't running.
- **A phone app.** An optional app for Android and iOS pairs with your computer by QR code or link, and remembers several computers.
- **Install the dashboard from your browser** as its own app window, with no app at all.
- **Over Tailscale.** The dashboard works on your other devices away from home, through Tailscale.
- **Every page fits a phone**, and is easy to tap.
- **Connect your AI apps from the dashboard.** Settings › AI apps shows which apps are connected to a project, and Settings › GitHub shows whether `gh` is installed and signed in, with the steps to connect.

### AI usage

- **An AI usage page.** It shows what your AI apps spent by day, project, model and app, read from the apps' own logs on this computer, with a monthly limit warning. It reads Claude Code, Codex, OpenCode, Gemini CLI, Kilo, GitHub Copilot CLI, Amp, Droid, Cline, Qwen and pi-agent, with prices for their models.
- **Tokens go to the goal** the chat was working on.

### Settings, made simple

- **Settings is one small page per group**, from a gear menu that also has a Light / Dark / System switch. Help is a short menu too.
- **Turn every feature on or off** in Settings › Features, or pick **Lite** (just the plan itself, so your AI reads the least) or **Full** (every feature on, as Progressor starts). A feature switched off leaves your AI's tools and the dashboard.
- **The colourful theme is now Light**, beside Dark and System.
- **A Glossary** explains every page, setting, button, AI tool and command in plain English, and you can search it.
- **Set up is a quiet hint** on a project that lacks it, instead of a banner.

### More

- **Share the plan with a team**, or keep it private.
- **Import a plan** from Spec Kit, Taskmaster or a tasks.md, and send **webhooks** (signed JSON) when the plan changes.
- **Opt-in usage insights**, off by default, with an exact preview and nothing sent until you choose where.
- **Longer Ideas** keep their line breaks, and you can paste pictures into them.
- **A new walkthrough** starts with connecting your AI app.
- **Free for personal use**, with a commercial licence for companies. GitHub Sponsors sits beside Buy Me a Coffee.

## 1.6.1 · Your plans, the same on every computer

Plans made with earlier versions keep working as they are. Plan sync is off until you turn it on. Restart your AI's app after updating so it picks up the new version.

- **Plan sync between your computers.** Ask your AI to *turn on plan sync for this computer*. It runs `npx progressor-mcp sync connect`, which finds or makes a **private** `progressor-plans` repository on your GitHub, and keeps each project's goals, steps, notes and hand tests the same on every computer you connect. It works when a project's repository is public or its `.progressor` folder is kept out of git, because the plans live in their own private repository. A project is matched by its GitHub address, so the same project in different folders on Windows and Linux shares one plan. Sync runs by itself a few seconds after a change and every few minutes. With no internet, changes wait until you're back online. Messages and screenshots stay on each computer unless you turn on *Sync messages and screenshots* in Settings › Sync.
- **Two computers changing the same thing.** Changes to different goals or different steps are both kept. If the same step changed on both computers before they synced, the newer change is kept, and the other one is saved under Settings › Sync, so nothing is lost.
- **Choose which projects sync.** Sync every project, or only the ones you tick in **Settings › Sync › Which projects sync**. Your AI can do it from a project's folder: `sync connect --only-this` turns sync on for just that project, `sync add` and `sync remove` pick projects, and `sync all` goes back to every project.
- **A sync badge in the top bar.** While sync is on, a small badge says *Synced 3 min ago*, *Syncing…*, *Offline · 2 waiting*, *Sync problem* or *1 new clash*. Click it to open Settings › Sync.
- **Worktrees don't take a project's place.** When a project has extra git worktrees with the same GitHub address, the main folder's plan is the one that syncs.
- **No more flashing windows on Windows.** Progressor's calls to git no longer flash a console window.

## 1.6.0 · Milestones, richer statistics, true time worked, the dashboard on your phone, and a fuller Home

Plans made with earlier versions keep working as they are. Restart your AI's app after updating so it picks up the new tools.

- **Milestones: the plan as first made, beside what really happened.** Each project can have milestones above its goals, on a new **Milestones** page. Each one shows two columns: **Planned** (its target date and goals as first planned) and **Actual** (the goals added, removed or cancelled since, side trips, and how far its date has moved). Later changes to a milestone are kept with the reason. Your AI plans them (`save_milestone`), and is told which milestone it is working towards.
- **Time worked is true.** Time worked counts only while work was really going on, near your AI's replies and plan changes, with gaps over 20 minutes left out, and steps that ran at the same time counted once. A step left waiting overnight no longer adds hundreds of hours. The estimate lines on a project's Dashboard now agree with each other.
- **The dashboard on your network.** A new setting opens the dashboard on your phone, tablet or another computer on the same network. Scan the QR code or type the short code once to sign in a device. Only this computer can change the setting. Phones and tablets get a menu drawer that closes when you pick a page.
- **Removing a project no longer takes minutes.** It finishes in a second or two and says what it is doing. If the dashboard is busy, it says so after 20 seconds and offers **Try again**. Home and Statistics are now worked out again only for a project whose plan changed, so the dashboard stays quick with many projects.
- **A daily chart you can switch.** **Each day** on Statistics (every project, and each project's Dashboard) has a **Show** picker: **Steps finished**, **Goals finished**, **Time worked** or **Tokens used**. It follows the 7 days / 30 days / 90 days / All time picker, and your browser remembers the choice. Progressor now keeps AI tokens by day, and reads earlier days back from the chats still on your computer.
- **Quiet housekeeping is no longer "work".** Changes Progressor makes by itself (a status call clearing a stale claim, running a routine or checking up) no longer count as work in time worked, the calendar or when in the day work happens.
- **Hovering a bar no longer widens it.** The tallest bar in the when-in-the-day chart (and its long label) no longer widens and covers its neighbour, and a bar shows one tooltip instead of two.
- **Richer statistics.** Both Statistics pages (every project, and each project's Dashboard) have a **7 days / 30 days / 90 days / All time** picker, kept in your browser; each tile shows its number for that period and how it changed against the period before, such as *up 30%*. New charts: steps finished per week over 12 weeks (stacked by project on the all-projects page), a calendar of the days work happened, and when in the day work happens. The estimates now show as a picture, from *much faster* through *about right* to *much slower*, with how far off they were week by week. A new **Pace and cost** section shows how long a goal takes from first step to last, how long steps waited on you and on others, and the AI tokens (and money, when prices are set) used, and the project table gains an AI tokens column and a 12-week trend line per project.
- **Statistics for every project.** A **Statistics** page under **For every project** in the sidebar adds up every project's numbers: time worked, steps finished each day, how the estimates held up, side trips and the longest steps. **Each project** below it is a table (steps done, steps to go, time worked, the last two weeks, side trips) you can sort by any column, and a project's name opens its own Dashboard.
- **A smaller coffee button and a Help link to GitHub.** **Buy me a coffee** in the top bar is now a small icon; a click opens a little box with the link and a **Go** button (Escape or a click outside closes it), and **What's new** has a **Buy me a coffee** button beside the version. The **?** Help menu gets **Progressor on GitHub**, for the README and features.
- **Work on other projects from any folder.** With the new setting **Work on other projects from any folder** (Settings › Other projects, on by default), your AI can claim, work on and finish a goal in another project without opening that folder, and start a plan in a folder you name (`start_project`, which refuses a folder that does not exist). A goal a live chat in that project holds is never taken. Turn it off and only the old limits apply.
- **A goal with every step done no longer reads as paused.** If a chat ended or let go of a goal whose steps are all done, it now reads as built and waiting on your tests (or as finished when there is nothing left to try), so your AI does not think work is left.
- **The plan check-up spots work that has probably landed.** An open step whose files already have commits since it was added is listed, so your AI closes it instead of starting a helper on it.
- **A shorter status on big plans.** When more than 8 goals wait on your tests, your AI is shown the 4 oldest and a count of the rest.
- **Things to try.** A page in each project lists every untried thing across its goals, the goal that has waited longest first, with **Won't test** for a whole goal and **Close old** for everything untried for more than 30 days (each asks first). The sidebar link shows the count and turns bold past 15, and your AI is told when the pile has grown.
- **Links open what they name.** A `?project=` link opens that project's Dashboard, not a goal picked by itself, and the first-run tour no longer swaps your project for the sample when you arrive by a link.
- **A fuller Home.** Home is laid out in two columns: Needs you and **Things to try** (every goal with something to try, the longest waiting first) on the left; Working now, **This week** (steps finished each day, beside the week before) and **Coming up** (the next milestones across your projects) on the right. Each can be hidden in Settings › Home page.
- **Rules for everything, About this computer and About me have their own pages**, under **For every project** in the sidebar, instead of one long card at the bottom of Home.
- **Home opens faster.** The dashboard works out Home's answers in the background as soon as it starts, reads less for each goal, and shows the page's frame at once while the rest fills in.

## 1.5.1 · A Sponsor button on GitHub, and the Python package fixed

- **A Sponsor button on GitHub.** The repository page has a **Sponsor** button that opens Buy Me a Coffee, like the button beside Help on the dashboard.
- **The Python package builds again.** It no longer carries shortcut links that Python's build tool refuses, so `uvx progressor-mcp` gets the new version from PyPI.

## 1.5.0 · Less bookkeeping, plans on every computer, and an AI that tries things itself

Plans made with earlier versions keep working as they are. Restart your AI's app after updating so it picks up the new tools.

### Less bookkeeping

- **Steps follow git and pull requests.** A step ticks itself off once its branch is merged, and a step whose pull request's checks passed shows as checked. Each step shows its pull request and whether its checks passed, on GitHub and on Gitea, while the pull request is still open too.
- **Helpers show on their step.** A helper chat working in its own copy of the project (a git worktree) uses the main project's plan, gets the rules and its step by itself when it starts, and shows on the step its branch is for.
- **The helper limit counts real chats.** It counts the chats at work, not steps marked as with a helper, and a rule that says it in words ("only one helper at a time") sets it too, in every project.
- **Hand a goal to another chat in one call**, and when a change is refused, Progressor says which chat holds the goal.
- **How long steps waited**, and on whom (you, CI, someone else), shown on the goal page and in a step's details.
- **Reports on a step.** A helper's write-up is kept on its step, and opens on the dashboard as a page.

### Your AI tries things itself

- **Things to try are your AI's job first.** Your AI tries each one itself (the dashboard, its tools, the command line), marks it **Works**, **Doesn't work** or **Won't test** with a note on what it did and saw, and fixes what fails. Its marks show as **Tried by the AI**. Only what truly needs you, like your own accounts or another computer, waits for you. Your own mark always replaces the AI's.

### Fewer calls, shorter answers

- **About half the calls.** Your AI can finish a step and add its things to try and decisions in the same call, finish a goal and start the next in one call, and look up several items at once.
- **Shorter answers.** Your AI's status leaves out the rules when nothing changed (in Claude Code with Progressor's hooks set up), and the line added to each of your messages only shows when something changed.

### Plans on every computer

- **Plan sync.** If you work on the same projects from more than one computer, Progressor can keep every plan in one private GitHub repository of yours. Turn it on with `npx progressor-mcp sync connect` (or ask your AI); it then syncs in the background, merging changes goal by goal. Off until you turn it on. See [docs/sync.md](docs/sync.md) and **Settings › Sync**.

### Also new

- **Install with Python.** `uvx progressor-mcp` runs Progressor with no Node installed.
- **A note when a newer version is out**, on the dashboard.
- **A Buy me a coffee button** beside Help in the top bar.
- **Fixes from trying everything:** a group's empty box takes a dropped project, the live dot is grey while the page first connects (red only once it has lost touch), Sort opens a folded Finished list, steps recorded as done get their finished time, and the "Now" line names steps waiting on someone instead of calling everything done.
- **License:** unchanged. It now says that a commercial license may come with a fee, agreed when you ask.
- **A new video** of all of it, and new pictures in the README.

## 1.4.0 · A clearer Home, Ready to launch?, and fewer tools

Plans made with earlier versions keep working as they are. Your AI's tools have new names in a few places (see **Fewer, clearer tools** below); your AI picks them up by itself when it restarts.

### Home

- **Working now comes first.** The top of Home lists what your AI is working on, with the step it is on right now.
- **Needs you, by project.** Everything waiting on you is grouped under each project, with a count, in a box of a fixed height that scrolls inside, so the rest of Home stays close by. **Not now** shows when you point at a row. Choose how tall the box is in Settings › Look › Home page.
- **A card for each project:** a progress bar of finished goals, what your AI is doing, how many things need you, its **Ready to launch?** answer and when it last changed. The card of a project your AI is working on is highlighted and gently moves.
- **Groups, and your own order.** Press **+ Group** beside Projects in the sidebar, then drag projects into groups and into any order (or press Alt+Up / Alt+Down). Home's cards follow the same groups, and every browser on your computer shows the same.
- **A clearer sidebar.** Each project has a letter tile instead of a file icon, a count of what needs you and a pulsing dot while your AI works on it. Inside a project, its **Needs you** list scrolls in its own box too.
- **The live dot** in the top bar is green while the page is live and red when it has lost touch, in every theme.

### Knowing where things stand

- **Ready to launch?** A page for each project, and a question you can ask your AI, that answers *"can we ship?"* in one line, then lists what is left for your AI, for you and for other people, and the serious risks nothing is reducing. Your AI can mark the goals a launch needs.
- **Risks.** Each project keeps a list of what could go wrong, how likely and how bad, and the goals that reduce each risk. Your AI starts and updates it by itself; a serious risk nothing is reducing shows in Needs you.
- **Pull requests and checks.** On GitHub and Gitea, each goal and step shows its pull requests and whether their checks passed, failed or are still running. A goal whose latest checks failed shows in Needs you. Turn it off in Settings › AI & plan › Pull requests and checks.
- **What goals cost.** Each goal and step shows the tokens your AI used on it, counted by itself as it works, and money too if you put your AI's prices in Settings.
- **Since you last looked.** A project's Dashboard page starts with what your AI did while you were away.
- **Waiting on someone else.** A step can wait on a person other than you, such as a lawyer or a teammate, with what they need to do. Those show apart from what waits on you, on Home and on the project's Dashboard page.
- **Finished goals and steps by day.** Sort the Finished list and group it by the day goals were added or finished, and show a goal's steps by the day they were done.

### Things to try

- **A note with any mark.** Each thing to try has a note box beside **Add a screenshot**: write what you saw, then press **Works**, **Doesn't work** or **Won't test** (now a button like the other two). Your AI gets the note at its next step.
- **Screenshots.** Paste a screenshot into the note, or pick a file; it is kept with the goal's pictures.
- **Try them one by one.** Go through everything waiting to be tried, one at a time, across all your goals. Your AI is reminded once a day when things wait untried.

### Notes and settings

- **Copy rules for everything into a project.** A project's **Project notes** can copy in rules and the About texts from **Rules and context for everything**, to keep them with that project or change them there only.
- **More in Settings.** New sections for **Home page** (how tall Needs you is, which parts Home shows, bringing back what you put off), **Motion**, **What goals cost** and **Pull requests and checks**.

### License

The license is unchanged: PolyForm Noncommercial 1.0.0, free for personal and other noncommercial use. It now says plainly, in LICENSE.md, the README and the dashboard's About section, that any other use (in or for a business, or selling, hosting or building a product on Progressor) needs a commercial license from the author, with a form to [ask for one](https://github.com/racstan/progressor-mcp/issues/new?template=commercial_license.yml).

### Fewer, clearer tools

Your AI has 31 tools instead of 43, each with one job. [The tool index](docs/tools.md) lists them in one line each. What changed, for anyone who named the old ones in their own instructions or scripts:

- `start_task`, `complete_task` and `drop_task` are now `update_tasks` with the action `start`, `complete` or `drop`.
- Each add and update pair is one `save_` tool: `save_decision`, `save_note`, `save_risk`, `save_hand_test` and `save_standing_instruction`. Without an ID it adds; with one it changes, and an empty text removes.
- `claim_resource`, `release_resource` and `list_resources` are now `resource`, with the action `claim`, `release` or `list`.
- `get_rules` is now `get_status` with `for_helper: true`.
- `add_person` is gone: `set_task_state` takes the person's `role`.

### Steadier

- **A home for small fixes.** Quick fixes that belong to no goal go in a standing **Small fixes** goal instead of an unrelated one.
- **Shorter replies.** Your AI is sent the rules and context once per chat instead of after every step, and estimate advice says what steps really took.
- **Faster on big projects.** Home and a project's pages load in a fraction of a second, even on big projects with many goals.
- **Safer saving.** Two chats writing the same plan at once on Windows never overlap, a failed save never leaves a half-made goal, and nothing typed into the plan can add fake steps or make it unreadable.
- **Tools that say what really happened.** A tool refuses fields it doesn't take, says when a step was already done, and frees a closed chat's goal even when its process number was reused.
- **A safer dashboard.** Only the dashboard's own page can change a plan, and no request reaches files outside the project.
- **The walkthrough** (the first-run guide, called the tour before) covers Ready to launch?, Working now, pull requests and checks, tokens, Try them one by one and Since you last looked. Loading shows a short animation, and buttons say when they are busy.
- **A new video** of all of it, and new pictures in the README.

## 1.3.1 · Rules for everything, and tidying up

Plans made with earlier versions keep working as they are.

- **Rules and context for everything.** A new card on Home holds rules your AI follows in every project and anywhere it uses Progressor on this computer, even in a folder with no plan yet, such as *Never push to GitHub without asking me*. Next to them, **About this computer** (your setup: the operating system, tools, where CI runs) and **About me and how I work** (your preferences). Add, reword, mark as **Must never be broken** or remove rules there, or just tell your AI *"in all my projects…"* and it saves the rule for you. Your AI gets them as soon as it connects, before any project's own rules, and passes them to its helpers.
- **Remove messages.** In a goal's conversation and on **Message your AI**, point at a message you wrote, or a question you answered, and press **Remove**: it goes, with its answer, after you confirm. **Clear all finished messages** removes every one your AI has read or answered. Messages it hasn't read yet keep **Take back**, and a question still waiting for your answer can only be answered. Your AI is not told.
- **Change what your AI noted.** On a goal's **Notes** tab, each note and decision has **Edit** and **Remove**, and a note can be marked **Dealt with** or opened again. Your AI is told at its next step, and each change is in History, so it can be undone. **About this project**, and the two About texts on Home, have **Remove** next to **Edit**.
- **Remove a project from the dashboard.** Point at a project in Home's sidebar and press **×**. After you confirm, the dashboard forgets it, even if it sits in a folder the dashboard scans. Its files and plan are not touched, and it comes back by itself if your AI uses Progressor there again.
- **Long lists stay in their box.** **Needs you** on Home and the **Plan check-up** card on a project's Dashboard page keep a fixed height, and scroll inside, however much is in them.

## 1.3.0 · Your AI does more by itself, and a new license

Plans made with earlier versions keep working as they are. Everything new runs by itself; each part has a section on the new Settings page if you want to change how it works, and none of it needs anything from you.

### License

- **Progressor is now under the PolyForm Noncommercial License 1.0.0.** It stays free for personal use with no commercial purpose (study, research, hobby projects and the like) and for charities, schools, public research bodies and government institutions. Any other use, including use by a business, needs a separate license from the author. See [LICENSE.md](LICENSE.md).
- **1.2.2 and earlier stay under GPL-3.0-or-later.** Copies of those versions keep that license.

### Undo, and a record of the work

- **History and undo.** Every change to the plan, by your AI or by you on the dashboard, is kept on a new **History** page with who made it, when, and the lines it changed. **Go back to before this** undoes a change and everything after it, after you confirm, and going back can itself be undone. Your AI can do the same when you ask it to undo something. Messages with your AI are never changed.
- **Steps linked to their commits and tests.** When a step is finished, Progressor notes the commits made for it, the branch and the test run behind it, and shows them on the step (*2 commits on main · 715 passed*), linked when the project is on GitHub, GitLab or Gitea. If the step's files still have changes not saved in git, your AI is warned and the step says *Not saved in git yet*.
- **Handoffs.** Your AI writes up a stretch of work for whoever picks it up next: what was done, the decisions, what is left open and what comes next, from facts Progressor gathers. It writes one after each release by itself, and whenever you ask, by dates or by the last few commits. They are kept on a new **Handoffs** page, with **Copy**.

### Plans that look after themselves

- **Estimates that learn.** Progressor compares how long steps really took with your AI's guesses and corrects the finish times it shows you. Your AI sees one line saying how far off its guesses have been, and the Dashboard page has a card on how good the estimates have been.
- **A plan check-up.** At the start of each conversation your AI looks the plan over once: mixed line endings, files left by a save that didn't finish, goals held by a conversation that has ended, steps finished with no record of their work, missing pictures. What is safe to repair is repaired, and can be undone from History; the rest is listed on the **Plan check-up** card, with **Check now**.
- **Changelogs written from finished goals.** A release goal bundles the finished goals since the last version. Progressor gathers their steps, decisions and commits, and your AI writes the changelog entry and the new version number from them. It still asks you before tagging or publishing.
- **Goals that wait on other goals,** in the same project or another one. They say *Waits on …* with a link, their expected finish starts after the other goal's, and your AI is reminded if it starts one early.
- **Goals that come back.** Your AI can make a goal repeat every day, week, two weeks, month or on a weekday, such as a weekly dependency check. A fresh goal is added by itself when one is due, never while the last one is still open. They are listed under **Goals that come back** on Project notes, with **Pause** and **Stop**.
- **Ways to go.** For a big choice your AI offers 2 to 4 options as cards, each with a picture and a line, and marks the one it recommends. Pick one, ask for others, or do nothing: it goes ahead with its own pick, and changes course if you pick another one later.

### Staying in touch

- **Phone notifications** through the free ntfy app: a push when your AI asks a question, has something for you to try, finishes a goal, offers ways to go, or a bug report comes in. Use the default, with a private ntfy.sh address Progressor makes and a **Copy** button, or your own server, topic and token. Pick which ones you want, and **Send a test** to check it works.

### New pages and a new look

- **Calendar.** The project by month, week, day or as a list: steps finished, goals added and finished, releases, hotfixes, your hand tests and handoffs, and ahead of today the steps planned next, when each goal should be done and when goals that come back are due.
- **Hotfixes** has its own page in the sidebar, listing the project's urgent bugs, open ones first, with the box to report a new one.
- **Settings is a page of its own**, from the gear at the top or the sidebar, instead of a narrow panel. Its sections are grouped into Look, Notifications, AI & plan, History & releases, Advanced and About, with a menu on the left on a wide window that folds away to a slim rail. Every section has **Reset this section**, and **Reset all settings to defaults** puts everything back. Settings for how Progressor works are kept on your computer, for every project, and a project can have its own.
- **Breadcrumbs** at the top of every page, such as *Home › Bindery › Dashboard*. Home and the project take you back; on a phone the trail shortens instead of running off the screen.
- **Statistics is now called Dashboard**, and it comes first among a project's pages in the sidebar, right after Home. Old links to it still work.
- **Every project page says which project it is about**, in its heading and the browser tab: *Bindery Dashboard*, *Bindery Wishlist*, *Message your AI about Bindery*. In the sidebar, the project's pages sit under its name.
- **Vibrant is the default theme**, with a new logo. Light, Dark and System are still there, in black, white and greys.
- **Search is much faster.** Results now come back in a few hundredths of a second instead of about two seconds with many projects.
- **A note that Progressor is free**, in bold at the bottom of Settings and Help: there is no paid version or subscription, and anyone selling one is not us.
- **A short tour for first-timers.** The first time you open the dashboard, a welcome says in bold that Progressor is free and anyone selling it is not us, then six quick steps point at Home, a goal, Needs you, Message your AI, the Dashboard and Calendar, and Settings. It shows them on a sample project, "Sample: Recipe box", marked Sample in the top bar, so there's always something to see, even before your first project; your own projects come back, right where you were, when it ends. The sample lives only in the page: it's never saved, listed, searched or shown to your AI. Close it with **Skip** or **×** and it comes back once next time; finish it, or tick **Don't show again**, and it's gone for good. People updating from an earlier Progressor don't get it, just What's new. **Take the tour again** is in Help, and Settings › Look has **Take the tour** and a switch, **Show the tour when the page opens**.
- **What's new opens by itself after an update**, the first time you open the dashboard on a new version, with that version's changes. Tick **Don't show again** to stop it; it's still in Help › What's new, and the dot on Help still says when there's something new.
- **Sort the goals on the Dashboard page**: newest or oldest first, longest time spent, most over its estimate, most side trips, or A to Z. The list scrolls in its own box, so a long one doesn't stretch the page.

### Setup

- **The dashboard can run on its own, in the background.** Usually it runs inside your AI's app and stops when the last one closes. Choose **Always, in the background** under Settings › Advanced (or run `progressor-mcp daemon install`) and a small process starts when you log in and keeps the dashboard up with no AI app open: about 30 MB of memory on Windows with two dozen projects, as Task Manager counts it. Your AI chats still each run a small Progressor process to talk to it, but the dashboard itself runs only in the background one: it takes the page over from the chat that was serving it, and if it stops, a chat takes the page back. A newer Progressor takes it over smoothly after an update. Switching in Settings shows a clear wait message, rides through the moment the page changes hands, and says when it's done. It starts at login without admin rights: a script in your Startup folder on Windows, a LaunchAgent on macOS, a systemd user service (or an autostart entry) on Linux. `progressor-mcp daemon status` says whether it runs; `stop`, `start` and `uninstall` do what they say. It's off unless you or your AI turn it on.
- **A Docker image.** Progressor also comes as `ghcr.io/racstan/progressor-mcp`, for Intel and ARM computers, with the dashboard at http://localhost:4800. See *Run it with Docker* in the README.
- **One command sets up Claude Code and Claude Desktop.** `progressor-mcp init` now also adds Progressor to Claude Desktop when it is installed, including the Microsoft Store version on Windows. Running it in a second project leaves Claude Desktop on the project it already has and says how to switch (`--desktop`).

### Fixes

- **The plan's lock works on Windows**, and a crash in the file watcher is fixed.

## 1.2.2 · Hotfixes, and What's new

- **Report a bug and it jumps the queue.** Paste a bug report, such as one from a customer, on the new **Report a bug** page, or ask your AI to add a hotfix. It goes to the top of your goals with a **Hotfix** tag, after any older hotfix, and keeps the report word for word on its page. See [Hotfixes](docs/using.md#hotfixes).
- **Every AI chat in the project is told** until one takes it: that chat finishes the step it is on, writes a test that shows the bug, then fixes it.
- **What's new in Help.** This list of changes is now on the dashboard: open Help and click What's new. A dot on the Help button says there is a version you haven't looked at yet.

## 1.2.1 · Smoother bookkeeping for your AI

- **Your AI sees a goal's steps when it looks the goal up**: the open steps with what each is for, then the finished and cancelled ones by name. Before, it had to open the plan file to see them.
- **A wrong call names the fields the tool takes**, required ones first, along with the correct example, so your AI gets it right on the next try.
- **No needless calls after finishing a step.** The hint after a finished step used to tell your AI to start the next one, even when it had already built it. Now it says to finish an already-built step straight away, and to finish several in one call.
- **Steps stay true to what was built.** When the work turns out different from a step's description, your AI is asked to update the description as it finishes the step, so the plan matches what really happened.

## 1.2.0 · Longer wishes, and files on wishes

- **No length limit on wishes.** Write as much as you like; you now write them in a bigger box (Ctrl+Enter adds). Your AI reads the whole wish, but is only told how a long one starts when you add or change it.
- **Attach files to a wish.** Images, PDFs or any file, up to 25 MB each. Images show as small previews and PDFs open in the browser. The files stay on your computer in `.progressor/attachments/` and out of git, and go away with the wish.
- **Your AI is only given where each file is, never what is in it**, so a big picture or PDF doesn't fill up its memory. It opens one only when it needs to.

## 1.1.1 · Fewer calls, fewer tokens

- **Finished goals wait on your tests instead of looking paused.** When your AI has built everything but you still have things to try, the goal shows as *Waiting on your tests* under Needs you. It finishes by itself once you mark the last one, and if something doesn't work, it reopens with a new step to fix it.
- **Your AI hears your messages sooner in Claude Code.** If a project is missing Progressor's hooks, your AI is told once, with the command that adds them. Without the hooks, what you write on the dashboard only reaches it the next time it checks in.
- **Less bookkeeping for small changes.** Your AI can record a small finished change and the thing for you to try in one go, and it only marks a step as started when the work takes more than a few minutes.
- **Fewer wasted retries.** When your AI calls Progressor the wrong way, the answer shows it a correct example, so the next try works.

## 1.1.0 · A wishlist for each project

### Wishlist

- **A Wishlist page for each project**, in the sidebar. It's for what you want from the project as a whole, in your own words, apart from goals and steps. Add a wish, reword it, tick it off when you have it (it moves to *You have these*), or remove it.
- **Your AI reads the wishlist but never changes it.** It sees your open wishes every time it checks where the work stands, it's told when you change one, and it may suggest goals from them. The wishes are kept in `.progressor/wishlist.md`.

### Highlights

- **What to look at stands out.** Wherever the dashboard shows your AI's words (things to try, steps, notes, messages), things to click in "quotes", menu paths like Settings › Notifications, file names like `start.ps1` and code are picked out by themselves. In Vibrant each kind has its own colour; Light, Dark and System use bold, a chip and an underline.

### Pop-ups

- **A desktop pop-up when a goal is finished**, from any project. Turn it on in Settings (your browser asks once for permission); it works while a dashboard tab is open, even in the background. Click it to open the goal.

### Messages and Needs you

- **The number on Message your AI counts new replies** from your AI that you haven't read, and opening the page clears it. Before, it counted every message your AI hadn't answered, so it could stay up however often you looked.
- **The dashboard's own notices are small lines.** When you change the rules, the project notes or the wishlist, the note your AI gets shows as a short grey line (*You added wish w1 to the wishlist*), not as a message you wrote.
- **Your AI sets the order of Needs you.** Goals that need you follow the order of the plan, in the sidebar and now on Home too, and your AI puts the one to check first at the top.

## 1.0.0 · Work with your AI from the dashboard

The dashboard is no longer only for watching. You can write to your AI and answer its questions, mark what you tried, see its screenshots, and edit the rules it follows, all from the page. It also has a calmer new look, with dates and times on everything. Plans made with earlier versions keep working as they are.

### Private by default

- **A new plan stays out of git.** When Progressor starts a plan in a project, it keeps the whole `.progressor/` folder out of git, so your plan stays on your computer. To share it with git (your team, your other computers), just ask your AI; the [FAQ](docs/faq.md#is-my-plan-private-should-i-commit-the-progressor-folder) says how. Projects that already have a plan are left as they are.

### Statistics

- **A Statistics page for each project**, in the sidebar: steps done, time worked, goals finished and side trips at the top; a bar chart of steps finished each day over the last two weeks; how long steps took against their estimates; how often the work stepped off the plan and how those side trips ended; the longest steps; and a line for each goal. All worked out from the plan, nothing new is recorded.
- **Statistics on Home** add the same up across all your projects, with a line per project that opens its Statistics page.

### Out-of-date warning

- **The dashboard says when the page is out of date.** If Progressor was updated after you opened the page, or the page has been out of touch with Progressor for a minute, a bar at the bottom says so, with a **Refresh** button. It goes away by itself once things are back to normal.

### A new README

- **The README shows the dashboard as it is now**: a new demo video and GIF, and screenshots of every part (steps, the map, Needs you, Conversation, Statistics, Project notes, Home and the themes), from a sample project that `scripts/demo.mjs` records.

### Fixes

- **The Finished group in the sidebar closes again.** While you were looking at a finished goal, clicking Finished did nothing. Now it closes, and stays closed until you open it or look at another finished goal.

### When each step started and finished

- **The Steps list says when a step was finished**, at the end of its row (*Done 14:02*, *Cancelled yesterday 09:00*), and when the step being worked on started (*Working on it · since 13:50*). A step's details and the map say *Started today 13:50 · finished 14:02*; hover for the exact date. Steps finished before this show when they last changed, which is when they were finished. In the plan's files: two lines, `started` and `finished`, written by Progressor.

### Edit the project notes yourself

- **Add, change and remove your AI's rules on the dashboard.** Project notes has **+ Add a rule** (tick **Must never be broken** for a hard rule), and each rule has **Edit** and **Remove** (Remove asks first). **About this project** has **Edit** too, with a character count. Your AI is told about each change at its next step, as a message you can see on Message your AI.

### Handier links on the dashboard

- **Copy for your AI is now short.** It copies a one-line pointer, such as *Step t3 "Login page" (in progress) in goal "Sign-in". Look it up with get_item progressor://sign-in/t3 (.progressor/goals/sign-in.md:12).* Your AI has Progressor, so it looks the rest up itself; paste it and say what you want.
- **Show in folder.** A goal and each step have a **Show in folder** button that opens your file manager where the plan is saved (Explorer and Finder select the file; on Linux its folder opens). Only files inside the project can be shown, and only from the dashboard's own page.
- **What waits on you moves a little.** The Needs you box breathes slowly, its label and the waiting step pulse gently, and Needs you in the sidebar and on Home has a beating dot. Turned off when your computer asks for less motion.

### Dates on everything

- **Every goal, step, decision, note and thing to try now says at what date and time it was added, who added it (your AI or you) and when it last changed.** On the dashboard it shows in the goal's header, in a step's details and on the map, and under each decision, note and thing to try; hover a date to see the exact day and time. Your messages show when they were sent and answered. Plans you already have keep working: they just have no dates until something changes. In the plan's files: two lines, `added` and `updated`, written by Progressor.

### Plans kept safe

- **A damaged plan file is no longer written over.** If your list of goals (or one goal's steps) was pasted over or edited into something Progressor can't read, it used to be treated as empty and the next change replaced it, so other goals could vanish. Now Progressor stops and says which file it could not read, and leaves it as it is. Fix the file (git can restore it) and carry on. A new or empty file works as before.
- **Saving is safer on Windows.** If another program holds a plan file for a moment, Progressor now tries again a few times before saving another way, and no longer leaves a stray `.tmp` file behind.

### Lighter for your AI

- **Short answers for step changes.** Starting, finishing or dropping a step, and ending a side trip, now answer in a line or two and where the work stands, instead of repeating all your rules and background each time. A busy session costs your AI far fewer tokens.
- **A shorter status when no goal is taken.** It lists only goals that are active, paused or planned, and just counts the finished and cancelled ones.
- **Shorter standing guidance for your AI.** The instructions your AI reads at the start are about half the size, with the same rules; the detail now lives in each tool's own description.

### Helpers and checks

- **Where a helper's work is.** When your AI hands a step to a helper, it can record the helper's branch, folder and a label (such as the model). They show on the step in the dashboard and in your AI's status, and are kept after the step is done. If a finished step's branch still holds work that was never merged, or a step has sat in *Checked* for more than a day, your AI's status warns about it. In the plan's files: `helper`, `helper branch`, `helper folder` lines, plus `checked since`.
- **What was checked.** When your AI marks a step *Checked* it can add one short line on what it checked, such as *715 passed, live send OK*. It shows on the step in the dashboard and in your AI's status. In the files: an `evidence` line. The tool descriptions ask your AI to give it.
- **Locks on shared things.** Some things only one AI chat or helper can use at a time, such as a window that lets just one copy run. Your AI can now mark one as *in use* (`claim_resource`, with a reason, and a label for a helper it claims for), see who has what (`list_resources`) and release it (`release_resource`). A second claim is refused with who has it, since when and why, so the second helper does not start and report a pass that tested nothing. A lock frees itself after 30 minutes (up to 4 hours if asked, and claiming again refreshes it) or when the chat that made it ends. Your AI's status lists what is in use, and the dashboard shows it small under your goals: *In use: dev window, by helper: media run, 4 m*. Locks are kept in the computer's temp folder, not in `.progressor/`, so they never show up in the plan or in git.
- Plans from before keep working unchanged.

### Things to try by hand

Some things only you can test. Your AI now keeps them in a list on the goal instead of in its chat summary, where they got lost, and you cross them off yourself on the dashboard.

- **A list on each goal.** Your AI adds what to try, optionally with the step it is about (new tools `add_hand_test` and `update_hand_test`). The dashboard shows it as **Things to try by hand**, under the goal's banner.
- **You mark each one.** **✓ Works**, **✗ Doesn't work** (you type a few words) or **Won't test**, and **Undo** takes a mark back. This is the first thing you can change on the dashboard besides stopping a server: a small `POST` that only the dashboard's own page can send, written through the same code as the tools while holding the plan's lock. The dashboard's hub version is now 4.
- **A failure becomes a step.** *Doesn't work* adds a pending step to the goal, *Fix: …*, with your words in its details, linked both ways (and reopens a finished goal). Undoing the mark cancels that step if your AI hasn't started it.
- **Your AI sees your marks.** `get_status` lists what is still to try and, once, the new marks, failures with your note first; hand tests also show in `get_item` and in Claude Code's session-start status. A goal can't be completed while something is still to try, unless your AI is told to finish anyway (`unmarked_hand_tests_ok`).
- **In the files:** a `## Hand tests` section (`[ ]` not tried, `[x]` works, `[/]` doesn't work, `[-]` won't test) with `task`, `note`, `marked`, `task added` and `seen` lines, and a `from hand test` line on the added step. Plans from before keep working unchanged. See [the format](docs/markdown-format.md#hand-tests).

### Pictures on the dashboard

- **Your AI can show you a screenshot or a short screen recording** instead of naming a file in the chat. It appears as a small picture under the step or the thing to try that it is about, and in a *Pictures* list at the top of the goal's Notes tab. Click one to see it large; press Escape, click outside it or use the close button to go back. Recordings have play controls.
- **Pictures stay on this computer and out of git.** They are copied into `.progressor/pictures/`, and Progressor adds that folder to `.progressor/.gitignore` for you, as it does for your conversations. Your original file is not moved or changed.
- **Limits.** Pictures (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`) and recordings (`.webm`, `.mp4`) up to 10 MB each, each with a short caption. Your AI can also take a picture back. In the plan's files: `.progressor/pictures/<goal>/`, with an `index.json` listing them.

### Talk with your AI from the dashboard

You can now write to your AI from the dashboard, and your AI can ask you things there instead of stopping in the chat.

- **Write to your AI.** Each goal has a box under its banner: type what you want and press **Send**. Your AI reads it the next time it updates the plan (every few minutes while it works, or when the next chat starts; nothing can interrupt a chat), does what you asked and replies. You see *sent*, *read by your AI* and the reply under your message, and you can **Take back** a message your AI hasn't read yet.
- **Write to your AI about the whole project.** **Message your AI** in the sidebar is for things no single goal covers, such as "stop everything" or "start on the logo next". Whichever AI chat in the project checks in next reads it, even one not working on a goal, and replies there. It is kept in `.progressor/talk/_project.md`, out of git like the rest.
- **Answer your AI's questions.** When your AI needs you to choose, it asks on the dashboard with a button per answer, plus **Something else…** for your own words, and carries on with other work meanwhile. The goal shows **Waiting on you** until you answer. Your answer reaches your AI at its next update and is kept in the goal's decisions.
- **For your AI:** new tools `ask_developer` and `reply_to_developer` (with `whole_project: true` for a message to the whole project). New messages and answers are shown once, at the top of `get_status` and at the end of any other tool's answer for a goal it holds; in Claude Code the prompt hook also mentions them. `get_status` lists messages not replied to and questions still open.
- **Kept on this computer, out of git.** What you write is saved in `.progressor/talk/`, apart from the plan, and Progressor adds that folder to `.progressor/.gitignore` by itself, so it never lands in your project's history or on GitHub. The box says so: *Kept on this computer only, not saved in git.* Your answers to questions are also saved as decisions in the plan, which is shared with your code.
- **In the files:** one talk file per goal, `.progressor/talk/<goal>.md`, with `## Messages` and `## Questions`. See [the format](docs/markdown-format.md#messages-and-questions) and [ADR 0005](docs/adr/0005-developer-talks-to-the-ai-from-the-dashboard.md). Plans from before keep working unchanged.

### A steadier dashboard

- **Live updates on Linux.** On Linux the dashboard only noticed the first change to each goal and then went quiet until Refresh or its 15-second timer, because Node's folder watcher loses a file once it is saved by replacing it (how every save works). Each folder is now watched on its own, and every change shows at once.

- **Many tabs at once.** Browsers allow only six connections to one address, and each dashboard tab kept up to two live ones open, so with a few tabs open the page could stop loading. A tab now keeps one, and lets go of it while it is in the background; shown again, it reconnects and catches up.
- **No more blank page.** If part of the page fails to draw, you see a short message and a **Reload** button instead of an empty window; a failure in one goal's view leaves the sidebar working, and picking another goal tries again.
- **No old answers.** When the page asked the server twice in a row (a change, the timer, a click), a slow older answer could replace the newer one; now only the newest counts, and the roadmap and the goal are always shown from the same moment.
- **Plainer words.** A lock your AI holds itself reads *by your AI* instead of a session ID, and your AI's status says *1 works, 1 doesn't work*.
- Claude Code's status hooks start faster: they no longer load the whole MCP server to describe the hand tests.

## 0.9.0 · How long things take, and not too much at once

Your AI now says how long it expects each step to take, keeps track of how long it really took, and keeps to a limit on how many helpers work at once, so a big push doesn't overload your computer or leave more work to check and merge than your AI can keep up with.

- **Estimates.** When your AI plans, it gives each step a rough time, such as *45 m* or *2 h*, and can give a whole goal one before its steps are worked out. It updates them when it learns more. In the plan's files each is an `estimate` line.
- **Time taken.** Progressor clocks each step from when your AI starts it or hands it to a helper until it's done, released or cancelled; while a step is set back to *To do* the clock stops. A step's details show both: *Took 1 h 10 m, estimated 45 m*, and your AI sees the same when it finishes a step, to guess better next time. In the files: `time spent` and, while it runs, `timing since`.
- **A limit on helpers.** Tell your AI *"at most 2 helpers at a time"* and it saves a rule that holds the limit (a `helpers at once` line). Your AI sees the limit when it starts and in the rules it passes to its helpers. If it hands out one step too many, the step is still handed out, but your AI gets a warning naming the limit. With no limit set, nothing changes.
- **A rough schedule.** From the estimates, the order of your goals and the limit, the dashboard shows what's running now, what comes next and when each goal should be done: *Now: 2 helpers busy, at most 2 at once · Next: Memory export · Phase 8 done in about 1 h (3 steps not estimated) · all goals done in about 4 h*. Steps without an estimate are counted, never guessed. Each goal's banner shows its estimate and expected finish, and your AI's status has the same in one short line.
- Plans from before keep working unchanged: without estimates or a limit, nothing new shows.

## 0.8.0 · Record work in another project's plan

An AI chat working in one project can now record work it did for another project in that project's plan, without you opening a chat there. Say a chat in your app fixes and releases a library the app uses: it adds *Release 0.7.1*, finished, to the library's plan.

- **The tools take a project.** Your AI can look at another project's plan and add a goal (finished or not) and put it in order, add and move along steps, finish a goal, and add decisions and notes there, naming the project as the dashboard does or by its folder. Only a project that already uses Progressor can be changed: a plan is never started from outside.
- **Clearly marked.** Everything changed from outside carries a pink **Updated from** tag with the project it came from, such as **Updated from kdeaichat**, on the goal, its steps, decisions and notes. Hover it: *This was changed by an AI chat working in another project*. While the latest change to a goal came from elsewhere, its status line says so too. In the plan's files it is an `updated from` line with the project and the time.
- **The other project's AI is told.** The next time the AI in that project looks at the plan, it reads what was changed from elsewhere since it last looked, once.
- **Work in progress is safe.** A goal that a chat in that project is working on can't be changed from outside, only given a note. Nothing is claimed from outside, and chats in both projects take turns writing a plan, so neither overwrites the other's change.

## 0.7.1 · The dashboard keeps up while helpers work

- A goal whose steps are with helper agents now says **Helpers working** in the sidebar and at the top of the goal, with how many steps are with helpers: *Helpers working · 3 of 5 steps with helpers · last update 19 min ago*. Before, it said *AI waiting* once the plan had been quiet for 15 minutes, though helpers were busy for most of an hour. *AI waiting* now means nothing is with a helper and nothing has changed for 15 minutes.
- The AI is told to mark each step as soon as it moves on (checked once it has checked a helper's work, released once it is merged), not all at the end, so the page moves while the work goes on.

## 0.7.0 · Progress that survives, and plans that match how the AI works

Your progress no longer depends on the chat: everything the AI knows about the project is saved where both of you can see it, so a new chat, a compressed memory or a different app picks up exactly where things stopped.

### Important context

- Each project has one **📌 Important context** page: your rules, then the project's background (what it is, key facts, choices that hold for the whole project). The AI keeps it up to date and reads all of it at the start of every chat and after its memory is compressed. Find it in the dashboard's sidebar, above Your goals.
- Rules can be marked as **must never be broken**. They come first everywhere and carry a **Must** label on the page.
- When the AI hands work to a helper agent, it can paste your rules into the helper's instructions in one go.

### Plans that match how the AI really works

- One chat can work on **several goals at once**, for example while helper agents work on two of them.
- Steps have four new states: **With a helper**, **Waiting on you**, **Checked** and **Released**, each with its own mark on the map and the list.
- A goal with a step **waiting on you** turns amber and says so in the sidebar, at the top of the goal and in All projects, so you see at a glance when something needs you.
- Each goal lists the **decisions** made along the way and **notes**, including notes found while working on another goal.
- The AI can move a step to another goal, and update several steps in one go, which uses fewer tokens.
- The reminder the AI gets with each message says how old it is, and warns when it may be out of date.

### Fixes

- A project set up on Windows now works on macOS and Linux too, and the other way round. Before, Progressor failed to start with "Executable not found in $PATH: cmd". At the start of a chat the AI now warns you if Progressor can't start in that folder.
- When a chat closes, however it closes, its goals are freed and the dashboard's address (port 4747) is handed back. Goals left behind by chats that ended are cleared the next time the AI reads the plan. If the dashboard has to use another port, the AI tells you why.

## 0.6.2 · Refresh and hide finished goals

- A **Refresh** button in the top bar loads the latest plan and running servers at once, instead of waiting for the next change.
- **Hide all** under the **Finished** heading hides every finished goal from your list in one click. The plan keeps them, and they're listed under **Hidden**, where you can show them again. Only your browser's list changes.

## 0.6.1 · The Finished group closes

- The **Finished** group in the dashboard's sidebar now opens and closes when you click it. Before, it stayed open while the goal on screen was one of the finished ones.
- The README explains that one running Progressor shows every project on the same dashboard, whichever project or app it was started from, and how to have Progressor in every project.

## 0.6.0 · Simple for anyone, in any app

Progressor is now made for people who don't code as much as for those who do: the AI manages the plan by itself, the dashboard speaks plain English, and the docs cover every MCP app.

### The dashboard

- **Plain words everywhere**: *step*, *side trip*, *Your goals*, *Finished when* and *cancelled*, with no IDs, tool names or file paths unless you ask for them.
- **A status line** says what the AI is doing: *AI working · step 3 of 7 · last update 2 min ago*; *AI waiting* when its chat is open but nothing has changed for 15 minutes; *AI stopped* when its chat has closed.
- **A Show menu** replaces the Detours switch: side trips (on), cancelled steps (off) and file names (off).
- **Fewer things up front**: the Live chip is a green dot with its words on hover, and every control explains itself on hover. Help keeps only the feedback links. The code editor, hidden goals and the running servers move to **⚙️ Settings → Advanced**. The plan's rules and Ideas are no longer shown.
- Empty pages tell you what to say to your AI instead of which tool it should call.
- The top bar fits a phone screen.

### The AI

- **It runs the whole loop by itself**: it plans new work and starts it, carries on with a paused goal, finishes a goal when every step is done, and tells you in a plain sentence, with the dashboard link.
- **It talks plainly**: no tool names, IDs or file names when it tells you what it's doing.
- **It can change or drop a rule** you gave it, with the new `update_standing_instruction` tool.
- **Ideas are gone**: the `record_idea` and `promote_idea` tools and the **/progressor:idea** command are removed, to keep things simple. Ideas already in a plan are kept in the file.
- **/progressor:setup** has the AI run the setup itself instead of asking you to.

### Any MCP app

- **The right project folder in every app**: Progressor asks the app which folder is open (MCP roots), and refuses to start a plan in your home folder, the top of a drive or the Windows folder, saying how to fix it. `get_status` shows the project folder.
- **`init` adds Progressor's note to `AGENTS.md`** as well as `CLAUDE.md`, since most apps other than Claude Code read `AGENTS.md`.

### Fixes

- Two side trips with the same title no longer mix up their details.
- A goal can only be finished once every step is done or cancelled and no side trip is open.
- Titles, reasons and rules given with line breaks are kept on one line, so they no longer break the plan file.

### Docs

- A short README with a setup message to paste into any AI app.
- New guides: [getting started](docs/getting-started.md), [setup for your app](docs/apps.md) (Claude Code, Claude Desktop, VS Code, Cursor, Windsurf, Codex and others), [using Progressor](docs/using.md), [questions](docs/faq.md), [troubleshooting](docs/troubleshooting.md) with a line to paste to your AI for each problem, and [updating and removing](docs/updating-and-removing.md).

## 0.5.2 · The top bar fits narrow windows

- In a browser window about half a screen wide, the dashboard's top bar ran past the right edge, hiding the view buttons, the Detours switch and the theme toggle. The search box now shrinks to make room, and below 820px the logo drops its name, so the whole bar fits down to about 700px.

## 0.5.1 · Commands that work with no text

- **/progressor:plan** and **/progressor:idea** no longer need text after them. Sent on their own, the Agent asks you in the chat what to plan or park, and your answer can hold anything: links, code, pasted text.
  - Some apps allow only plain words after a command. Claude's app refuses links and formatting there with "A command takes file @-mentions but no other @-mentions, slash commands, links, or inline formatting", so nothing was sent.
  - Plain words after the command still work as before.
- Troubleshooting in the README covers that error.

## 0.5.0 · More slash commands

### New commands

- **/progressor:next** picks up where the plan left off: it finishes an open Detour first, carries on with the Task in progress or starts the next one, and claims the paused Goal if no Goal is claimed (or asks which, when there are several).
- **/progressor:idea** parks an idea for later as an Idea, without working on it now.
- **/progressor:dashboard** gives the link to this project's dashboard, and opens it in the app's browser pane where there is one.
- **/progressor:setup** sets up the conversation's folder from the chat: the hooks, the note in `CLAUDE.md` and a Roadmap, after your OK.

### Progressor in every project

- Register Progressor once for your user (`claude mcp add --scope user progressor -- npx -y progressor-mcp`) and it runs in every conversation, whatever its folder; **/progressor:setup** then sets a folder up without a restart. See [docs/setup.md](docs/setup.md#use-progressor-in-every-project).
- `progressor-mcp init --no-server` sets a project up without adding it to `.mcp.json`, for an app that already runs Progressor in every folder.
- The server takes its project folder from `CLAUDE_PROJECT_DIR` when Claude Code sets it, as the hooks already did.

### Docs

- The commands are named as the `/` menu shows them, `/progressor:status (MCP)`, instead of `/mcp__progressor__status`, which only works when typed in full.

## 0.4.1 · Help and a shorter README

### Report a problem from the dashboard

- The ❓ Help menu opens with **Facing a problem?**: **Report a problem** and **Suggest an idea or share feedback** open a GitHub issue form with your Progressor version (and, for a problem, your system and browser) already filled in, next to a link to the open issues.
- The Help menu is there on every page, including before a project has any Goals.
- **Buy me a coffee** moves to the bottom of ⚙️ Settings.
- `progressor-mcp --version` (or `-v`) prints the version, for bug reports.
- New issue forms on GitHub for problems and ideas.

### A shorter README

- The README keeps what a new user needs: a **For AI agents** setup prompt to paste into your Agent's chat, a short install, how it works, the dashboard in brief, **Troubleshooting** for the common setup problems, and **Feedback and help**.
- The details move, unchanged, to [docs/setup.md](docs/setup.md), [docs/dashboard.md](docs/dashboard.md), [docs/reference.md](docs/reference.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## 0.4.0 · Search and long plans

### Search

- A search box in the top bar finds projects, Goals, Tasks and Ideas across every project as you type.
  - It matches titles, Outcomes, Task summaries, Idea notes and folders.
  - Press `/` or Ctrl+K to focus it.
  - Arrow keys and Enter open a result; a Task opens on its Goal's map with its details.
- The overview and the project switcher are one flat list of projects, those with work in progress first.
  - The Workspace headings are gone, and every project shows its full folder instead of a path relative to its Workspace (which showed "." for a Workspace that is itself a project).
  - Workspaces still decide which folders are scanned.
- On the overview, the cards narrow to the projects matching the search.

### Across view for long plans

- A plan too long for the screen wraps onto rows that turn back and forth like a snake, so a 45-Task Goal fits at a readable size.
- Detours branch and rejoin the right way on rows running in either direction.
- Each stop shows one file chip plus "+n", and long file names are shortened, so chips no longer overlap.

### Fixes

- The Servers panel no longer stays on "Loading…" when the dashboard is still served by a Progressor from before 0.3.1. It now says so and how to close that process.
- `/api/info` reports the process ID of the server serving the dashboard.

## 0.3.1 · Running servers

### Running servers in the dashboard

- A **🖥 Servers** button in the top bar shows how many Progressor processes are running.
- Its panel lists each one with its project, folder, Goal, memory and start time, and marks the one serving the dashboard.
- **Stop** ends a server after a confirm.
  - Only the dashboard's own page can stop one, never another website.
  - The server is asked to exit by itself, so no other program can be hit.
- When the server serving the dashboard stops, another running server takes the dashboard over within about 5 seconds.

## 0.3.0 · Setup, slash commands and shaping Goals

### One-command setup

- New `progressor-mcp init [folder]`. It registers the MCP server in `.mcp.json`, adds the status hooks to `.claude/settings.json`, adds a short note for the Agent to `CLAUDE.md` and creates an empty Roadmap.
  - It lists the changes and asks once; `--yes` skips the question.
  - Running it again changes nothing.
  - `--remove` takes it out again and leaves `.progressor/` alone.
- When run through npx, it says that npx adds about 1.5 seconds to every message and suggests a global install. The README's hooks section says the same.

### Slash commands

- Three MCP prompts, which Claude Code shows as `/mcp__progressor__status`, `/mcp__progressor__plan <goal>` and `/mcp__progressor__review [goal]`.

### Shaping Goals

- New tools:
  - `update_goal` renames a Goal or changes its Outcome.
  - `move_goal` reorders the Roadmap.
  - `drop_goal` drops a Goal with a reason.
- A Goal can have an **Outcome**, one line on what done looks like. It is shown in the status, the session-start hook, Copy as prompt and the dashboard banner.
- `add_goal` takes an optional short `id`.
- `add_goal` refuses a second Goal with the same title unless `allow_duplicate` is set.
- Finished work can be recorded in one call: `add_goal` with `done: true` and Tasks marked `done`.
- Clearer tool descriptions.

### Dashboard

- `progressor-mcp dashboard <folder>` now says when it remembers a new folder as a Workspace, and how to forget it.

## 0.2.1

- Dashboard: the Goal on screen stays on screen when it finishes, instead of jumping to the next planned Goal.
- The source is public at [github.com/racstan/progressor-mcp](https://github.com/racstan/progressor-mcp); the npm page links to it, and the README opens with a demo.
- Listed in the official MCP Registry as `io.github.racstan/progressor-mcp` (`mcpName` in package.json, `server.json` in the repository).

## 0.2.0 · Workspaces, Settings and finished Goals

Also includes the status hooks below: 0.1.2 was never published on its own.

### Workspaces

- New `progressor-mcp dashboard [folder]` command: opens the dashboard on a folder from anywhere, with no Agent running. It shows every project inside it, meaning every folder with a `.progressor/roadmap.md`, at any depth. Dependency, build and hidden folders are skipped.
- The folder is remembered as a Workspace in `~/.progressor/workspaces.json`, so its projects keep showing. `--forget` stops showing it; `--no-open` only prints the address.
- The project switcher groups projects by Workspace. When there is more than one project, the start page is an overview of every project's Goals in progress and how far along they are.

### Settings and finished Goals

- A **⚙️ Settings** panel holds:
  - the view a Goal opens in (Across, Down or List)
  - the theme (light, dark or match the system)
  - the editor for "Open in file", moved out of the navbar
  - how finished Goals behave
  - whether hidden Goals are shown

  Settings are saved per browser.
- A finished Goal turns green with a green dot until you open it, then moves to a collapsed **Done** group. A setting moves finished Goals to Done straight away instead.
- Right-click a Goal in the sidebar to hide it from the list, or to move a finished Goal to Done. This changes only what your browser shows.
- `claim_goal` on a done Goal reopens it, so work found after a review joins the same Task list; its finished Tasks stay done. Copy as prompt on a done Goal tells the Agent how.

### Fixes

- The dashboard loads faster. It now also listens on IPv6 loopback (`::1`), because browsers try `localhost` there first and waited up to two seconds for that attempt to fail.
- The dashboard's internal version is now 2, so a running 0.1.x dashboard is not shared. A 0.2.0 server uses the next free port until the old one exits.

## 0.1.2 · Status hooks for Claude Code (not published; shipped in 0.2.0)

- New `progressor-mcp hook <event>` command for Claude Code hooks, so the Agent no longer has to remember to check the plan:
  - `hook session-start` gives the Agent the full status at startup, on resume and after context compaction: the Goal, the current Task and its summary, any open Detour, the next Task and the Standing Instructions.
  - `hook prompt` adds a one-line reminder to every message, and stays silent when no Goal is being worked on.
  - It reads `.progressor/` straight from disk, needs no running server, and never blocks or fails a message. The README shows how to set it up.
- Dashboard: the navbar shows "Progressor" once and no longer shows Session chips. A new **Help** menu holds the Standing Instructions, the parked Ideas and a Buy Me a Coffee link.

## 0.1.1 · Dashboard fixes

- Text in backticks inside Task summaries and Detour Reasons is shown as code, instead of showing the backticks.
- The sidebar heading reads "Roadmap · N Goals", and the Goals sit on one rail, so it's clear they belong to a single Roadmap.

## 0.1.0

First release.

- MCP server for any MCP app, with tools for Goals, Tasks, Detours (Merge back, Return, Recalibration), Ideas and Standing Instructions.
- Progress stored as markdown inside the project: `.progressor/roadmap.md` and one Plan File per Goal.
- One live, view-only dashboard at `localhost:4747` for every project on the machine, with Metro (across and down) and checklist views, Open in file and Copy as prompt.
