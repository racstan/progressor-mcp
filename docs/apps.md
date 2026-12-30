# Setup for your app

Progressor is an MCP server: a small program your AI app starts in the background to give your AI extra tools. Every app that supports MCP can run it. The quickest way is to paste the setup message from the [README](../README.md#paste-this) into your AI's chat and let it follow this page for you. If you'd rather do it by hand, find your app below.

Everywhere on this page you need [Node.js](https://nodejs.org) 22 or later, and Progressor installed once on your computer:

```bash
npm install -g progressor-mcp
```

> **Without installing:** you can put `npx` with the arguments `-y progressor-mcp` wherever this page says `progressor-mcp`. It downloads Progressor when the app starts it, which is a little slower.

After you add Progressor to an app, **restart the app** (or reload its MCP servers), and approve the `progressor` server if it asks. Then ask your AI: *"Call Progressor's get_status and tell me what it says."* If it answers with the plan (empty at first) and a dashboard link, it works.

## Claude Code

In a terminal, in your project folder:

```bash
progressor-mcp init
```

That is the whole setup. It looks at what is installed on your computer, shows you what it will change, and asks once (add `--yes` to skip the question). When it is done it starts Progressor once to check that it runs, and tells you plainly what it did.

- **Claude Code** (the terminal app, and the **Code** tab of the Claude desktop app): it adds the `progressor` server to `.mcp.json`, two hooks in `.claude/settings.json` that hand your AI the plan at the start of every conversation and a one-line reminder with every message, a short note in `CLAUDE.md` and `AGENTS.md` telling the AI to use Progressor, and an empty plan in `.progressor/`.
- **Claude Desktop** (the chat app), if it is installed: it adds `progressor` to Claude Desktop's settings file, next to any servers you already have, and tells it which project folder to use. It finds the settings file for you, including the one the Microsoft Store version uses on Windows.
- **VS Code, Cursor, Windsurf and Codex**, where it finds them: it gives each one the address of Progressor's shared background process, in that app's own format (see each app below). VS Code counts when your project has a `.vscode` folder; Cursor and Codex when you have used them on this computer; Windsurf when its settings folder is there. Because these apps have nothing that starts the background process when a chat begins, `init` then also starts it when you log in.

If you only want some of them, add `--code` (just Claude Code), `--desktop` (just Claude Desktop) or `--apps` (just the other apps). `--all` means all of them. Running it again changes nothing that is already right, and updates anything that is out of date. To take it all out again, run `progressor-mcp init --remove`; it leaves your plan in `.progressor/` alone, it only removes Claude Desktop's entry if that entry points at this project, and it leaves Windsurf's settings alone, since they are for every project.

Then restart: Claude Code in that folder (approve `progressor` if it asks), and Claude Desktop by quitting it completely and opening it again. Claude Code's commands are in the `/` menu as `/progressor:status (MCP)` and so on.

**In every Claude Code project at once.** Instead of `init` in each project, register Progressor once for your user:

```bash
claude mcp add --scope user progressor -- progressor-mcp
```

Then type **/progressor:setup** in any project's chat: your AI adds the hooks, the notes and the empty plan to that folder for you. Use one way or the other, not both, or Claude Code starts two copies.

All your chats share one small background process. `.mcp.json` gets its address (`http://localhost:23682/mcp`), the same on every system. On your computer only, Claude Code gets the same address with the project folder added, so each chat knows its project from the start. If you set up Progressor in a project before 1.7, run `progressor-mcp init` there once more to switch it: an older setup keeps working, but it uses several times the memory. Claude Desktop still starts `progressor-mcp`, through `cmd /c` on Windows, and that command now passes everything on to the shared process (see [What an app that starts a command costs](#what-an-app-that-starts-a-command-costs)).

**On Windows**, `init` uses the right command for you. If you add Progressor by hand, give Claude Code the address: `claude mcp add --scope user --transport http progressor http://localhost:23682/mcp` (and have Progressor running: `progressor-mcp start --at-login`). Only if you must use the command, put `cmd /c` before it: `claude mcp add --scope user progressor -- cmd /c progressor-mcp`.

## Claude Desktop (the chat app)

The one command above sets this up too, if the app is installed (or `progressor-mcp init --desktop` for just this). **Claude Desktop works on one project folder.** It is not opened in a folder, so it uses the one `init` gave it. To work on a different project, run `progressor-mcp init --desktop` in that other folder (it switches Claude Desktop over), or just ask your AI to use another project: it can reach every project Progressor knows about by naming it in the `project` parameter, with no setup.

**The Code tab.** Claude Desktop shares this one connection between all its Code tab chats and doesn't say which folder each has open. So there Progressor leaves the folder above aside and tells the AI to name the chat's own folder in the `project` parameter. You don't have to do anything.

**By hand in Claude Desktop.** If you would rather edit the file yourself, open **Settings → Developer → Edit Config** and add Progressor under `mcpServers`, with your project's folder:

```json
{
  "mcpServers": {
    "progressor": {
      "command": "progressor-mcp",
      "args": [],
      "env": { "PROGRESSOR_ROOT": "C:\\Users\\you\\projects\\my-app" }
    }
  }
}
```

On Windows, use `"command": "cmd", "args": ["/c", "progressor-mcp"]`. On macOS and Linux the folder looks like `/Users/you/projects/my-app`. Save, then quit Claude Desktop completely and open it again.

## VS Code (GitHub Copilot)

`progressor-mcp init` does this for you when your project has a `.vscode` folder. By hand, create `.vscode/mcp.json` in your project (or run **MCP: Add Server** from the Command Palette, pick **HTTP** and enter the address):

```json
{
  "servers": {
    "progressor": {
      "type": "http",
      "url": "http://localhost:23682/mcp"
    }
  }
}
```

Note that VS Code calls the list `servers`, not `mcpServers`. Switch Copilot Chat to **Agent** mode, and start the server when VS Code asks (or with the ▷ Start link above it in `mcp.json`). VS Code tells Progressor which folder is open, so the plan lands in your project. Progressor's commands appear in the chat's `/` menu among the MCP commands.

## Cursor

`progressor-mcp init` does this for you. By hand, create `.cursor/mcp.json` in your project:

```json
{
  "mcpServers": {
    "progressor": {
      "url": "http://localhost:23682/mcp?root=${workspaceFolder}"
    }
  }
}
```

Cursor fills in your project's folder for `${workspaceFolder}`, so the same file works on every computer.

Then open **Cursor Settings → MCP** and check that `progressor` is on and shows a green dot.

## Windsurf

`progressor-mcp init` does this for you. By hand, open **Windsurf Settings → Cascade → MCP servers → View raw config**, which opens `~/.codeium/windsurf/mcp_config.json`, and add:

```json
{
  "mcpServers": {
    "progressor": {
      "serverUrl": "http://localhost:23682/mcp"
    }
  }
}
```

Windsurf calls the address `serverUrl`. Its MCP settings are for every project: Progressor asks Windsurf which folder is open. If Progressor says it cannot tell which folder is your project, put it at the end of the address: `http://localhost:23682/mcp?root=C:%5CUsers%5Cyou%5Cmy-app` (the folder with each `\` written as `%5C`, or `/home/you/my-app` as it is on Linux).

## Codex

`progressor-mcp init` does this for you: it adds Progressor to `.codex/config.toml` in your project, with the project's folder in the address. By hand, add:

```toml
[mcp_servers.progressor]
url = "http://localhost:23682/mcp?root=/home/you/my-app"
```

Codex reads a project's `.codex/config.toml` once you trust the project. If you added Progressor to `~/.codex/config.toml` before, with `command = "progressor-mcp"`, take it out there.

## Any other app

If your app can connect to an MCP server by its address (it may say HTTP, Streamable HTTP or remote server), give it:

- **address:** `http://localhost:23682/mcp`, with `?root=` and your project's folder at the end if the app doesn't say which folder is open

Otherwise give it the command:

- **command:** `progressor-mcp` (or `npx` with the arguments `-y progressor-mcp`)
- **arguments:** none
- **environment (only if needed):** `PROGRESSOR_ROOT` set to your project folder, for an app that has no folder open

## What each app gets

Claude Code is the one app that can run **hooks**: small commands that hand the AI your plan when a chat starts, add a one-line reminder to every message, and give the rules back after a long chat is trimmed. Every other app gets Progressor's tools and the dashboard, but not those.

| | Claude Code | VS Code, Cursor, Windsurf, Codex, Claude Desktop, any other app |
| --- | --- | --- |
| All Progressor tools and the dashboard | Yes | Yes |
| The AI is told how to use Progressor when it connects | Yes | Yes |
| Tasks follow your git commits by themselves | Yes | Yes |
| The plan is handed to the AI when a chat starts | Yes, by itself | The AI has to ask (`get_status`) |
| A short reminder with every message | Yes | No |
| The rules come back after a chat is trimmed | Yes, by itself | The AI asks again |
| The `/progressor:...` commands | Yes | No |

Progressor tells you this without nagging: the dashboard's *Active sessions* box names the app each chat runs in and, for an app without hooks, has a small closed note saying what that means. The AI is told once per chat to do the hooks' job itself (ask for the plan at the start, and again if it seems to forget) and to say so to you once. To make that more reliable, ask your AI to call `get_status` when you start a chat, or keep the note `init` adds to `AGENTS.md`, which these apps read.

## What an app that starts a command costs

All of Progressor runs in one shared background process: about 35 MB with no chat open and about 48 MB with two, a few MB more for each further chat. An app that connects by address (Claude Code, VS Code, Cursor, Windsurf, Codex) adds nothing to that. An app that can only start a command (Claude Desktop, and any app above that is set up with the command) gets a small go-between, which passes its messages to the shared process: **about 17 MB for each one it starts** (measured on Windows; a little less on Linux). Claude Desktop starts one for the whole app, so with it Progressor uses about 63 MB together. Wherever your app can use the address, use it.

## After adding it to an app other than Claude Code

So that your AI reads its instructions in every conversation, add Progressor's note to your project too. In a terminal, in your project folder:

```bash
progressor-mcp init --no-server
```

It adds a short note to `AGENTS.md` (which most AI apps read) and to `CLAUDE.md`, and creates the empty plan. It leaves your app's MCP settings alone. It also adds Claude Code's hooks to `.claude/settings.json`, which other apps simply ignore.

## Windows notes

- If an app can't start `progressor-mcp` or `npx`, use `"command": "cmd"` with `"args": ["/c", "progressor-mcp"]`.
- In JSON files, write folders with double backslashes: `"C:\\Users\\you\\my-app"`.

## Which folder Progressor uses

Progressor keeps the plan in a `.progressor` folder inside your project. To find your project, it looks, in this order, at:

1. the folder your app says is open (most apps tell it);
2. the project folder Claude Code gives it;
3. `PROGRESSOR_ROOT`, if you set it: the folder to use when no project folder is open;
4. the folder the app started it in.

An open folder that has no plan yet is never answered with another project's plan: Progressor says there is none and offers to start one.

It will not start a plan in your home folder, the top of a drive or the Windows folder, since that means the app started it outside your project. If you see that message, open your project's folder in the app, or set `PROGRESSOR_ROOT`. Every `get_status` ends with a `Project folder:` line, so you can check.
