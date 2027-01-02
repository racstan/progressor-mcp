<h1 align="center">Progressor</h1>

- **Do you find it hard to keep long-term goals on track** across weeks of AI sessions?
- **Do you find it annoying when your AI's chat gets compressed** and it forgets half your plan?
- **Do you want one good web page to manage every project on your computer** from your browser?
- **Do you lose track of what's done, half-done and next** when you hop between projects and AI apps?
- **Does your AI say "done" when it isn't,** or drift off the plan without telling you?
- **Do you switch between Claude Code, Cursor or Codex** and have to explain everything again?
- **Does a customer bug in the middle of a feature** throw all your other work off?
- **Do you walk away and miss the moment your AI needed you?**

**Progressor is built for you to progress, with all these things in mind.** Your AI writes its plan into your project and keeps it up to date as it works, and you see every project on one page in your browser. Free for personal use.

<a id="paste-this"></a>
**Start it with one command.** Progressor runs on its own, one small process for the dashboard and every AI app:

```bash
npm install -g progressor-mcp
progressor-mcp start --at-login
```

That starts it now and every time you log in; the dashboard is at **http://localhost:23682** and AI apps connect to **http://localhost:23682/mcp**. `progressor-mcp start` runs it in the terminal instead, `progressor-mcp status` says whether it runs, and `progressor-mcp stop` stops it. A computer that had Progressor before 1.7 stays on port 4747; change it in Settings › Advanced › Port, or with `progressor-mcp port`.

**Then set up your project in one paste.** Copy this into your AI's chat (Claude Code, Cursor, Codex, VS Code, any app with MCP), in the project you're working on. It installs and starts Progressor if needed, and sets everything up for you:

```text
Set up Progressor (https://github.com/racstan/progressor-mcp) for me in this project:
1. Run `node --version`. If Node is missing or older than 22, install Node 22 or later
   for this computer (or tell me exactly how, if you can't), then carry on.
2. Run `npm install -g progressor-mcp`.
3. Run `progressor-mcp start --at-login`. It starts Progressor now and every time I log in.
4. Run `progressor-mcp init --yes` in this folder. It sets up Claude Code, Claude Desktop,
   VS Code, Cursor, Windsurf and Codex wherever it finds them. If you are another app,
   also add the "progressor" MCP server to your settings as this guide shows:
   https://github.com/racstan/progressor-mcp/blob/main/docs/apps.md
5. Tell me to restart this app, and to approve the "progressor" server if it asks.
   After the restart, call get_status and tell me in plain words that Progressor
   is ready, with the dashboard link.
```

<p align="center">
  <a href="https://www.npmjs.com/package/progressor-mcp"><img src="https://img.shields.io/npm/v/progressor-mcp" alt="npm"></a>
  <a href="https://github.com/racstan/progressor-mcp/actions/workflows/test.yml"><img src="https://github.com/racstan/progressor-mcp/actions/workflows/test.yml/badge.svg" alt="Test"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue" alt="License: PolyForm Noncommercial 1.0.0"></a>
</p>

<p align="center">Website: <a href="https://progressor.racstan.dev"><b>progressor.racstan.dev</b></a> · Progressor Pro: <a href="https://progressor-pro.racstan.dev"><b>progressor-pro.racstan.dev</b></a></p>

<p align="center"><b>Free for personal use.</b> Using it in a business, or selling, hosting or building a product on it, needs a license from the author, which may come with a fee that we agree on together: <a href="https://github.com/racstan/progressor-mcp/issues/new?template=commercial_license.yml">ask for one</a>.</p>

<p align="center">
  <a href="https://youtu.be/QQzMHZgIpAk"><img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/youtube-thumbnail.png" alt="Watch Progressor in 90 seconds on YouTube" width="640"></a>
  <br>
  <sub><a href="https://youtu.be/QQzMHZgIpAk">▶ Watch it in 90 seconds</a> · <a href="https://youtu.be/Ragxn3TW9U8">Watch the full tour (8 minutes)</a></sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/demo.gif" alt="An AI works through &quot;Shopping list from recipes&quot;: the task it is on is highlighted, tasks tick off, a detour opens and comes back" width="900">
</p>

**New in 1.6.7:** sync without GitHub, and your own port.
- **Sync your plans through any folder:** pick one that Dropbox, OneDrive, MEGA, Proton Drive, Syncthing or the like keeps on your computers, in **Settings › Connections › Sync**. No GitHub, git or sign-in in Progressor. Plans move over from GitHub by themselves, and GitHub still works.
- **Choose the port** in **Settings › Advanced**. New computers start on 23682; the old address keeps working.

To move from GitHub to a folder, update and switch every computer: one on each doesn't see the other's changes.

**New in 1.6.6:** plan sync, reworked.
- **It never loses a plan:** missing files are put back instead of deleted everywhere, and a sync can be undone on the History page.
- **A second computer gets its plans by itself**, matched by any GitHub address.
- **You choose what happens when two computers change the same thing:** the newest change wins, your main computer wins, or both are kept. **Use this one instead** brings the other version back.
- **It says what doesn't sync, and why**, in **Settings › Connections › Sync**.

Update every computer you sync: one still on an older version can remove or overwrite plans.

**New in 1.6.5:** the status no longer contradicts itself, the Health check is short and stops guessing that untouched work is done, and your AI is never pointed to a tool you switched off.

**New in 1.6.4:**
- **See how much memory Progressor uses** in **Settings › Advanced** and the Help menu, against its 50 MB budget.
- **Lighter with big plans:** with 4 chats on projects of 190 goals each, about 49 MB instead of 65.
- **Always the right project:** the folder you have open comes first, and Claude Desktop's Code tab no longer gets another project's plan.
- **Subagent limits that count right:** a project's own limit replaces the global one, and each subagent is counted once.

**New in 1.6.3:** your AI sees every rule, warning and message Progressor sends it, plan sync never loses a change, and pages open faster.

**New in 1.6.2:**
- **A Board for every project**, a calm **Inbox**, and manual tests with a priority that your AI tries itself.
- **One small process** for the dashboard and every AI chat, about 50 MB, that runs on its own. Apps that can't connect by address, such as Claude Desktop, add a small connector of about 17 MB for each connection.
- **Lighter for your AI:** shorter tool descriptions, warnings said once, and no claiming a goal just to add a note or a manual test.
- An optional **desktop app**, the dashboard **on your phone's home screen**, an **AI usage** page, **restore points**, **What's stuck**, a **Glossary**, and **Lite, Standard or Full** in one click. See the [changelog](CHANGELOG.md).

<p align="center">
  <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/board.png" alt="A project's Board: goals in Planned, Under way, Inbox and Done columns, each card with its progress and what waits on you" width="900">
</p>

It works with any app that supports [MCP](https://modelcontextprotocol.io) (the standard way AI apps add tools): Claude Code, Claude Desktop, VS Code with Copilot, Cursor, Windsurf, Codex and others.

## Sound familiar?

### Your AI lost the thread

- **Vibe coding a project and can't keep track of what's going on anymore?**<br>
  Your AI writes its plan, a **goal** made of **tasks**, into your project and ticks each task off as it works. You see it live on one page in your browser, instead of hopping between projects in your IDE and sessions in your AI app: what it's doing right now, what's done and what's left.
- **Your AI's memory got compressed, and your plan went with it?**<br>
  Almost every AI app compresses long chats, and an AI that forgets the plan writes sloppy code and leaves bugs behind. Progressor keeps the plan in your project, not in the chat: say *"use Progressor"* and your AI carries on from the exact task it was on. Claude Code does it by itself.
- **Switched from Claude Code to Cursor or Codex and lost everything?**<br>
  The plan belongs to the project, not the app. Whichever AI app opens the project next reads the same plan and picks up where the last one stopped.
- **Your AI wandered off the plan and didn't tell you?**<br>
  It can't drift quietly. Every **detour** is recorded with its reason and drawn as a branch off the plan's map, so you see where the work left the route, and why.
- **Your AI says "done", but is it?**<br>
  Each finished task is linked to its commits, the test run behind it and, on GitHub or Gitea, its pull requests and checks. Anything only a person can check, like how it feels on your phone, waits for you with **Works** and **Doesn't work** buttons, and a note for your AI if you like.
- **Ready to ship?**<br>
  **Release checklist** answers it in one line, then lists what is left for your AI, for you and for other people.

### You're juggling too much

- **Working on several projects at once and drowning in the micromanagement?**<br>
  **Home** shows every project on one page: what your AI is working on now, what needs you, and how far along each project is, whichever AI app is doing the work. Group them and drag them into the order you like.
- **Walked away and missed the moment your AI needed you?**<br>
  Questions, manual tests and tasks to check all wait in **Inbox**, and a free [ntfy](https://ntfy.sh) push can reach your phone the moment one arrives.
- **A customer bug lands in the middle of a feature?**<br>
  Paste it in as a **Hotfix** and it jumps the queue. Your AI finishes the task it's on, writes a test that shows the bug, then fixes it.
- **A big decision, and you want a say?**<br>
  Your AI lays out 2 to 4 **ways to go** as cards, with its pick marked. Choose one, or don't: it goes ahead with its pick, and you can still change course later.
- **Your AI changed the plan and you want the old one back?**<br>
  **History** keeps every change to the plan, by your AI or by you. **Go back to before this** undoes it, and the undo can be undone too.
- **The dashboard dies the moment you close the chat?**<br>
  Progressor runs on its own (`progressor-mcp start --at-login`), from the moment you log in, with no AI app open. All of Progressor, with the dashboard and your chats together, fits in one small process.

### Your project is in it for the long run

- **Working on a project with long-term goals?**<br>
  Goals can wait on other goals, even in another project. Every task gets an estimate, every goal a rough finish, and the **Calendar** shows what comes next and when. Switch on learning in Settings and the estimates learn from how long tasks really took, so they get better as you go.
- **Release notes and weekly chores eating your evenings?**<br>
  Your AI writes the changelog and the next version number from the goals it finished, and asks you before publishing anything. Chores like a weekly dependency check become **goals that come back** by themselves.
- **Handing the project to someone else, or to yourself next week?**<br>
  Your AI writes a **handoff**, a plain write-up of what was done and what's next, after each release or whenever you ask.
- **Want a beautiful place to look up anything about your project?**<br>
  Every project opens on a board of its goals; every task as a list or a map, Statistics with the numbers, a Calendar, search across all your projects, and three themes: a colourful Light, a calm black-and-white Dark, and System, which follows your computer.

<p align="center">
  <a href="https://youtu.be/Ragxn3TW9U8"><img src="https://img.shields.io/badge/video-watch_on_YouTube-111111?style=for-the-badge" alt="Watch the video"></a>
  &nbsp;
  <a href="#paste-this"><img src="https://img.shields.io/badge/set_it_up-2_minutes-111111?style=for-the-badge" alt="Set it up"></a>
</p>

## What you get

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/goal.png" alt="A goal's tasks: three done with their times, the current one highlighted, a detour under the task it left from">
      <h3>Every task, live</h3>
      What the AI is working on is highlighted and moves; finished tasks say when they were done. A <b>detour</b> shows where the AI stepped off the plan, and why.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/map.png" alt="The plan drawn as a map: stops ticked off along a line, a detour branching off and a new task joining from it">
      <h3>The plan as a map</h3>
      Each task is a stop on a line. Detours branch off and rejoin, and tasks they add join the route, so you can see how the plan changed.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/answer-a-question.gif" alt="Your AI's question waits on the goal's page; one click answers it, and the AI keeps the answer as a decision">
      <h3>It says when it needs you</h3>
      A question, a task to check, a manual test on your phone: it all waits in <b>Inbox</b>, and you answer with a click. Your AI sees your answer at its next update.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/conversation.png" alt="A goal's Conversation: the AI's question and your answer, your message and the AI's reply">
      <h3>Talk to your AI from the page</h3>
      Write to your AI about one goal or the whole project, and its replies show up under your messages. What you write stays on your computer, out of git.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/dashboard.png" alt="A project's Statistics page: tasks done, time worked, goals finished, detours, and a bar chart of tasks finished each day">
      <h3>Statistics with the numbers</h3>
      How long tasks take against their estimates (and how the estimates are getting better), how often the work drifts, and what got done each day, for each project and for all of them on Home.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/notes.png" alt="Project context: rules the AI follows, one marked Must, and About this project, each with Edit">
      <h3>Rules your AI keeps</h3>
      <i>"Always ask before adding a dependency."</i> Lasting rules and the project's background live in <b>Project context</b>. Add, change or remove them there, and your AI is told.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/home-groups.gif" alt="Home: Active sessions, Inbox by project and a card for each project; a new group is made in the sidebar and a project dragged into it">
      <h3>Every project on one page</h3>
      <b>Home</b> shows what your AI is working on now, what needs you, and a card for each project saying how it's doing, in any app. Put projects in groups and drag them into any order.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/light.png" alt="The dashboard in the colourful Light theme">
      <h3>Light, Dark or System</h3>
      <b>Light</b> by default, colourful with black text, or a calm black-and-white <b>Dark</b>, or <b>System</b>, which follows your computer. <a href="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/dark.png">See dark</a>.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/try-by-hand.gif" alt="A manual test by hand: a note is typed for the AI, then Works is pressed">
      <h3>Try it yourself, then say how it went</h3>
      Anything only a person can check waits for you. Mark it <b>Works</b>, <b>Doesn't work</b> or <b>Won't test</b>, with a note or a screenshot for your AI, or go through them all with <b>Try them one by one</b>.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/readiness.png" alt="Release checklist: the verdict, then what is left for you and for your AI, goal by goal">
      <h3>Release checklist</h3>
      One line answers <i>"can we ship?"</i>, then lists what is left for your AI, for you and for other people, and the serious risks nothing is reducing.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/calendar.png" alt="The Calendar: tasks finished and goals added on each day of the month, and what comes next">
      <h3>A calendar of the work</h3>
      What your AI finished each day, releases and handoffs, and ahead of today, the tasks planned next and when each goal should be done.
    </td>
    <td width="50%" valign="top">
      <img src="https://raw.githubusercontent.com/racstan/progressor-mcp/main/docs/media/settings.png" alt="The Settings page: a menu of sections on the left, and the theme, pop-ups and phone notifications">
      <h3>Settings, all optional</h3>
      The look, pop-ups and phone notifications, and how your AI works, grouped on one page. Your AI runs the plan the same whether you ever open it or not.
    </td>
  </tr>
</table>

## Your progress is never lost

A compressed chat, a new chat or a different AI app never costs you your progress:

- **Everything is saved in your project.** The goals, every task and where each one stands, the detours and why they happened, the decisions made along the way, notes, your rules and the project's background are kept in plain files in your project folder, not in the chat.
- **Private, and yours.** The plan is plain markdown files on your computer: your plan and code are never sent anywhere (the few things that go over the network, such as the daily update check and the opt-in usage insights, are listed in [What leaves my computer?](docs/faq.md#what-leaves-my-computer)), and it's kept out of git unless you ask your AI to share it ([how](docs/faq.md#is-my-plan-private-should-i-commit-the-progressor-folder)). You can read every file, and delete them whenever you like. Work on more than one computer? Pick a folder they share, such as Dropbox, and every plan is the same on all of them ([how](docs/sync.md)).
- **The same plan for you and the AI.** What you see on the dashboard is what the AI reads, so you always know what's done, what's under way and what's waiting on you.
- **Works with what you already use.** Bring in a plan from Spec Kit, Taskmaster or a tasks.md ([how](docs/import.md)), and let Slack, n8n or your own script react when a goal finishes or something waits for you, with signed webhooks ([how](docs/webhooks.md)).

## Set it up

Paste [the message at the top of this page](#paste-this) into your AI's chat, in the project you're working on. You need [Node.js](https://nodejs.org) 22 or later, which the message checks for you (or [uv](https://docs.astral.sh/uv/) instead: see [Install it with Python](#install-it-with-python)).

Your AI does the rest. For Claude Code and Claude Desktop that one `init` command is the whole setup: it adds the server, the hooks that hand your AI the plan at the start of every conversation, and a short note telling the AI to use Progressor. To have Progressor in every project without setting each one up, add it once to your app's settings for all projects ([how, for each app](docs/apps.md)). If you'd rather do it yourself, [Getting started](docs/getting-started.md) walks through it, and [Setup for your app](docs/apps.md) has the exact settings for each app.

### Update it

```bash
npm install -g progressor-mcp@latest
```

Then restart your AI app. That's all: your plans, settings and projects stay as they are, and running `progressor-mcp init` again afterwards is safe (it changes nothing unless something is missing). Or paste this into your AI's chat:

```text
Update Progressor with `npm install -g progressor-mcp@latest`, then tell me to restart the app.
```

- **You'll be told:** when a newer version is out, the dashboard shows a notice with the command for your setup, and your AI is told once. Close it to hide it until the next version.
- **Check your version:** `progressor-mcp --version`, or ❓ Help on the dashboard. **What's new** opens on the dashboard by itself after an update.
- **Chats that were already open** keep the old version until they restart; the dashboard says so if one of them is serving the page.
- **Progressor started at login** (`progressor-mcp start --at-login`) moves to the new version by itself; nothing to do.
- **Set up with `npx`?** It updates itself the next time your app starts it.
- **Python?** With uvx, `uv cache clean progressor-mcp`; with `uv tool`, `uv tool upgrade progressor-mcp`; with pip, `pip install -U progressor-mcp`. Then restart your app.
- **Docker?** `docker pull ghcr.io/racstan/progressor-mcp`, then restart your app. For the always-running dashboard container, `docker rm -f progressor` and run its command again.

Removing it is just as short: see [Updating and removing](docs/updating-and-removing.md).

### Install it with Python

Would you rather not install Node? Progressor is also on [PyPI](https://pypi.org/project/progressor-mcp/), and that package brings its own Node, so all you need is [uv](https://docs.astral.sh/uv/) (or pip). It is the same Progressor, so everything else in this README applies as it is. In your project's folder:

```bash
uvx progressor-mcp init
```

That sets up Claude Code and Claude Desktop with `uvx progressor-mcp` as the command. For other apps, the server entry is `"command": "uvx", "args": ["progressor-mcp"]` ([where each app keeps it](docs/apps.md)); then run `uvx progressor-mcp init --no-server` in your project's folder.

Prefer a fixed install? `uv tool install progressor-mcp` or `pip install progressor-mcp` gives you the `progressor-mcp` command, used just like the npm one.

### Run it with Docker

Would you rather not install Node? Progressor also comes as a Docker image, `ghcr.io/racstan/progressor-mcp`, also on [Docker Hub](https://hub.docker.com/r/rachitasthana/progressor-mcp) as `rachitasthana/progressor-mcp`. You don't start the container yourself: your AI app starts one for each conversation, so you save the command it should use, once. Your project folder has to be mounted into the container, because that is where the plan is kept.

**1. Download the image** (optional; it also downloads the first time it's used):

```bash
docker pull ghcr.io/racstan/progressor-mcp
```

**2. Claude Code.** In your project's folder, on macOS or Linux:

```bash
claude mcp add progressor -- docker run -i --rm -v "$PWD:$PWD" -w "$PWD" -v progressor-data:/data -p 127.0.0.1:4800:4800 ghcr.io/racstan/progressor-mcp
```

On Windows, mount the folder under `/work` and say so: `-v "C:\Projects\shop:/work/shop" -w /work/shop -e PROGRESSOR_ROOT=/work/shop`.

**3. Claude Desktop, Cursor, Windsurf and other apps.** The same command goes in the app's MCP settings, with your project's folder in place of `/path/to/your/project`:

```json
{
  "mcpServers": {
    "progressor": {
      "command": "docker",
      "args": ["run", "-i", "--rm",
        "-v", "/path/to/your/project:/path/to/your/project", "-w", "/path/to/your/project",
        "-v", "progressor-data:/data", "-p", "127.0.0.1:4800:4800",
        "ghcr.io/racstan/progressor-mcp"]
    }
  }
}
```

VS Code calls the list `servers` instead of `mcpServers`, and Codex and others use their own format: [Setup for your app](docs/apps.md) shows where each one keeps it.

The dashboard is then at **http://localhost:4800**. The `progressor-data` volume keeps the project list and your settings between runs. Using Docker for two projects at once? Give the second its own port: `-p 127.0.0.1:4801:4801 -e PROGRESSOR_PORT=4801`.

**4. Dashboard only, always running.** To keep the dashboard up with no AI app open, run it as its own container that restarts by itself. Mount your projects' folder at the same path as in the commands above, so it can read their plans:

```bash
docker run -d --name progressor --restart unless-stopped -v progressor-data:/data -v "$HOME/projects:$HOME/projects" -p 127.0.0.1:4800:4800 ghcr.io/racstan/progressor-mcp daemon run
```

With this one running, leave `-p 127.0.0.1:4800:4800` out of the commands in steps 2 and 3. `docker stop progressor` stops it, and `docker rm progressor` removes it.

## Then just talk to your AI

Tell it what you want to build, as you would anyway: *"Add a login page with Google sign-in."* It plans the work as a goal, shows you the tasks, and starts. You don't need to learn any commands. If you want to nudge it, these work in most apps' `/` menu:

| Command | What it does |
| --- | --- |
| `/progressor:next` | Carry on where the work was left |
| `/progressor:status` | Where things stand, in a few lines |
| `/progressor:plan` | Plan something new together |
| `/progressor:dashboard` | The dashboard's link |
| `/progressor:review` | Check a goal against what finished looks like, and add tasks if something is missing |
| `/progressor:setup` | Set Progressor up in this project |

## On the dashboard

Open **http://localhost:23682** (your AI gives you the link). Everything on it is optional: your AI runs the plan by itself, and the page lets you watch and step in when you want to.

**Where it runs.** Progressor is one small process on your computer that serves the dashboard and every AI app. `progressor-mcp start --at-login` starts it now and at every login, with no AI app open (or choose **Always, in the background** under Settings › Advanced); `progressor-mcp stop --at-login` undoes that. Without it, the first AI chat that needs Progressor starts it, and it stops when you log out.

**Finding your way**

- **Home** shows every project at once. **Active sessions** comes first, with the task your AI is on. **Inbox** follows, grouped by project in a box of a fixed height that scrolls inside. Then a card for each project: a progress bar, what the AI is doing, how many things need you, its **Release checklist** answer and when it last changed. Then the numbers across all of them.
- **Your projects, your way:** in Home's sidebar each project has a letter tile, a count of what needs you and a pulsing dot while your AI works on it. Press **+ Group** to make groups, and drag projects into them and into any order (or press Alt+Up / Alt+Down). Home's cards follow the same groups.
- **Global rules**, **About this computer** and **About me**, each its own page in the sidebar: rules your AI follows in every project and anywhere it uses Progressor on this computer, such as *"Never push without asking me"*, plus facts about your setup and how you like to work. Add them there, or tell your AI *"in all my projects…"*. A project's **Project context** can copy any of them in, to keep them with that project.
- **Remove a project** from the dashboard: point at it in Home's sidebar and press **×**. Its files and plan stay as they are, and it comes back if your AI uses Progressor there again.
- **Breadcrumbs** at the top of every page say where you are, such as *Home › Bindery › Dashboard*; click Home or the project to go back.
- **Search** in the top bar (press `/`) finds projects, goals and tasks across all your projects as you type.
- **On your phone or tablet too:** turn on **Settings › Connections**, then scan the QR code it shows with your phone's camera. With [Tailscale](docs/dashboard.md#away-from-home-with-tailscale) it works away from home too, over HTTPS with `tailscale serve`. Off until you turn it on, and every device signs in first ([how it is kept safe](SECURITY.md#the-dashboard-on-your-network)).
- **Desktop app (optional):** a small app for Windows, macOS and Linux that shows the dashboard in its own window, with a tray icon, an optional start at login and system notifications, and starts Progressor if it is not running. Download it from the [GitHub Releases page](https://github.com/racstan/progressor-mcp/releases/latest) ([details](docs/desktop-app.md)); it is not code-signed and uses more memory than a browser tab. Progressor works the same without it.
- **On your phone's home screen:** there is no app to download. Open the dashboard on your phone and a banner at the top shows the steps for that phone: on an iPhone, Safari's **Share › Add to Home Screen**; on Android, Chrome's **⋮ › Install app** or **Add to Home screen**. It then opens full screen from its own icon, like an app ([details](docs/dashboard.md#on-your-home-screen)). Close the banner and it stays closed.
- **Connect GitHub (optional):** Progressor uses GitHub for pull requests and checks on your goals, and, if you choose it, for plan sync (which normally uses a folder such as Dropbox's and needs no GitHub). Both go through GitHub's own tool, `gh`, and its sign-in, so Progressor never sees a password or token. **Settings › Connections › GitHub** shows whether `gh` is installed, whether you are signed in (and as whom), and whether the project's git remote is on GitHub. If something is missing it gives the steps with a Copy button: install it (`winget install --id GitHub.cli` on Windows, `brew install gh` on a Mac, `sudo apt install gh` on Debian or Ubuntu), then run `gh auth login` in a terminal and press **Check again**. It looks only when you open the page. Everything else works without GitHub.
- **Settings** has its own page, from the gear at the top or the sidebar, split into small pages (Look, Notifications, Phone and network, Features, Usage insights, Goals, Estimates & cost, Checks, GitHub, Manual tests, Sync, Sharing, History & releases, Advanced and About), with a list of pages that folds away. Among them: which parts **Home** shows, **Motion**, **What goals cost** and **Pull requests and checks**. Nothing there is required: Progressor works fully with the defaults.
- **A short walkthrough** the first time you open the dashboard: a welcome that says Progressor is free (anyone selling it is not us), then the main parts of the page. Close it with Skip or ×, tick Don't show again, or take it again from ❓ Help or Settings › Look, where **Show the walkthrough when the page opens** turns it on or off. If you're updating from an earlier Progressor, you get What's new instead.
- **Light, Dark or System.** Light, the colourful one with black text, is the default; Dark keeps to black, white and greys; System follows your computer.

**Each goal**

- **What the AI is doing:** *AI working*, *Waiting on you*, or *AI stopped* when its chat has closed, with how far along each goal is. What it's working on right now is highlighted and gently moves.
- **Every task, as a list or a map,** with detours (where the AI stepped off the plan, and why), decisions and notes. Each says when it was added, by whom, and when it changed.
- **Commits and tests on each task:** a finished task shows the commits made for it and the test run behind it, linked when your project is on GitHub, GitLab or Gitea.
- **Pull requests and checks on each goal:** on GitHub and Gitea, each goal and task shows its pull requests and whether the automatic checks passed, failed or are still running; a goal whose latest checks failed shows in Inbox.
- **How long it will take:** your AI estimates each task and each goal shows a rough finish, *done in about 2 h*. The estimates learn: Progressor compares how long tasks really took with the guesses and corrects the finish times.
- **Goals that wait on other goals** say *Waits on …*, even on a goal in another project, and their finish starts after that one's.
- **Inbox:** a question, a task to check or a manual test waits in one place, and you answer with a click. Mark a manual test **Works**, **Doesn't work** or **Won't test**, with a note and a screenshot for your AI if you like, or go through them all with **Try them one by one**. **Ways to go** shows 2 to 4 options as cards, with your AI's pick marked; if you don't choose, it goes ahead with its pick, and you can still change course later.
- **Talk to your AI** about one goal, or the whole project from **Message your AI**. Its replies show under your messages, and a number counts the ones you haven't read.
- **Pictures:** your AI can attach a screenshot or recording to a goal or task, so you see the change instead of reading about it.
- **What it cost:** each goal and task shows the tokens your AI used on it, counted by itself as it works, and money too if you put your AI's prices in Settings.
- **Copy for your AI** and **Show in folder** on every goal and task.

**Each project's pages, in the sidebar** (under the project's name, Dashboard first; each page's heading names its project, such as *Bindery Dashboard*)

- **Hotfixes:** paste a bug report, such as one from a customer, and it goes to the top of your goals. Every AI chat in the project is told; the one that takes it finishes the task it is on, writes a test that shows the bug, then fixes it. You can also just tell your AI: *"Hotfix: checkout fails when the cart has a coupon."*
- **Release checklist:** one answer to *"can we ship?"*: what is left for your AI, for you and for other people, and the serious risks nothing is reducing.
- **Milestones:** the bigger pieces of work above your goals, the plan as first made beside what really happened, with how far each one drifted. Your AI plans and keeps them by itself.
- **Risks:** what could go wrong, how likely and how bad, and the goals that reduce each one. Your AI keeps the list by itself.
- **Project context:** the rules your AI keeps and the project's background, which you can edit or copy in from the Global rules, and **Goals that come back**: goals your AI set to repeat, such as a weekly dependency check, which you can pause or stop.
- **Ideas:** what you want from the project as a whole, in your own words, with files or pictures attached if you like. Your AI reads it and may suggest goals from it, but only you change it.
- **Dashboard:** **Since you last looked** (what your AI did while you were away), the numbers worked out from the plan, with every goal in a list you can sort (newest, longest, most over its estimate…) (called Statistics before 1.3.0), with the **Health check** card: what your AI's last look over the plan fixed, and **Check now**.
- **Calendar:** the project by month, week, day or as a list: what your AI finished, releases, hotfixes and handoffs, and ahead of today, the tasks planned next and when each goal should be done.
- **History:** every change to the plan, by your AI or by you, with what it changed. **Go back to before this** undoes a change and everything after it, and going back can itself be undone.
- **Handoffs:** write-ups of a stretch of work for whoever picks it up next. Your AI writes one after each release, or when you ask for one between two dates.

**Staying in touch**

- **Phone notifications** through the free [ntfy](https://ntfy.sh) app: a push when your AI asks a question, has something for you to try, finishes a goal, offers ways to go, or a bug report comes in. Turn it on in Settings, then copy the private address Progressor made into the app with one click, or use your own ntfy server.
- **A desktop pop-up when a goal is finished,** from any of your projects, if you turn it on in Settings.
- **Never out of date:** if Progressor was updated, or the page lost touch with it, a bar says so with a **Refresh** button. **What's new** opens by itself the first time after Progressor is updated, with what changed (tick Don't show again to stop that), and is always in ❓ Help.

More in the [dashboard guide](docs/dashboard.md).

## What your AI does by itself

You never have to ask for these, and each one has a section in Settings if you want to change how it works:

- **Keeps the plan tidy.** At the start of each conversation it gives the plan a health check, repairs what is safe to repair, and lists the rest.
- **Records the work.** Each finished task is linked to its commits, branch and test run, and your AI is warned when a task's files are not saved in git yet.
- **Learns from its estimates.** It sees how far off its guesses have been, so its next ones are better.
- **Writes the changelog.** When it's time for a new version, a release goal gathers the finished goals and commits since the last release, and your AI writes the changelog entry and the new version number from them. It asks you before tagging or publishing anything.
- **Brings routine work back.** A goal can come back every day, week, two weeks, month or on a weekday; a fresh one is added when it's due, never while the last one is still open.
- **Hands over.** It writes a handoff after each release, and whenever you ask.
- **Works across projects.** When a chat in one project does work for another, it records it in that project's plan, tagged *Updated from*.

More in [Using Progressor](docs/using.md#what-your-ai-does-by-itself).

## If something goes wrong

Most problems can be fixed by asking your AI. [Troubleshooting](docs/troubleshooting.md) lists the common ones, each with a line you can paste to your AI. Still stuck? [Report a problem](https://github.com/racstan/progressor-mcp/issues/new?template=bug_report.yml), or use **❓ Help** on the dashboard, which fills in your version and system for you.

## Docs

- [Getting started](docs/getting-started.md): setting up, step by step
- [Setup for your app](docs/apps.md): Claude Code, Claude Desktop, VS Code, Cursor, Windsurf, Codex and others
- [Using Progressor](docs/using.md): goals, tasks, detours, and what to say to your AI
- [The dashboard](docs/dashboard.md): everything on the page
- [Questions](docs/faq.md) and [Troubleshooting](docs/troubleshooting.md)
- [Updating and removing](docs/updating-and-removing.md)
- [Plans on every computer](docs/sync.md): keep each project's plan the same on all your computers, through a folder such as Dropbox's or a private GitHub repo
- [Sharing a plan with your team](docs/teams.md): put the plan in git for everyone on the project, while each person's messages, pictures, cost and history stay their own
- [Tool index](docs/tools.md): all 34 tools your AI has, in one line each
- [Reference](docs/reference.md): commands, the AI's tools, settings and the file format, for the technically curious
- [Contributing](CONTRIBUTING.md): working on Progressor itself

## Feedback

What you run into shapes what comes next. [Share an idea or feedback](https://github.com/racstan/progressor-mcp/issues/new?template=idea.yml), even a sentence helps, or [see the open issues](https://github.com/racstan/progressor-mcp/issues).

<p align="center">
  <a href="https://mcprush.com/to/progressor-mcp?ref=badge"><img src="https://mcprush.com/badge/progressor-mcp/card.svg" alt="Progressor MCP server"></a>
</p>

## Support

Progressor is free for personal and other noncommercial use. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/rachitasthana); the dashboard has a **Buy me a coffee** button beside Help, and the link is on the Settings page too.

## License

Copyright (C) 2026 Rachit Asthana

Progressor is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- **Free, no need to ask:** personal use with no commercial application (your own projects, study, research, hobbies), and use by charities, schools, public research bodies and government institutions. You may use, change and share it for these.
- **Needs a commercial license from the author:** any other use. That includes using it in or for a company, for paid client work, and selling it, hosting it for others, or building a product or service on it, changed or not. A commercial license may come with a fee, which we work out together when you ask. **[Ask for a commercial license](https://github.com/racstan/progressor-mcp/issues/new?template=commercial_license.yml).**

Without that license, commercial use is not allowed. See [LICENSE.md](LICENSE.md) for the full terms. Versions up to 1.2.2 were released under GPL-3.0-or-later, and copies of those versions keep that license.
