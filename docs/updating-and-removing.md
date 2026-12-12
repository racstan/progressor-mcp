# Updating and removing

## Updating

**You'll be told.** When a newer version is out, a notice at the top of the dashboard says so, with the command to update for how you installed it, and your AI is told once so it can offer to do it. Close the notice to hide it until the next version, or turn it off in Settings › Notifications › New versions (then Progressor asks npm nothing).

```bash
npm install -g progressor-mcp@latest
```

Then restart your AI app. Chats that were already open keep running the old version until they restart; the dashboard tells you if one of them is serving the page.

> **Ask your AI:** *"Update Progressor with `npm install -g progressor-mcp@latest`, then tell me to restart the app."*

If you set Progressor up with `npx` instead of installing it, it updates itself the next time the app starts it.

To see which version you have: `progressor-mcp --version`, or ❓ Help on the dashboard. Progressor started at login (`progressor-mcp start --at-login`) moves to the new version by itself. With Docker, `docker pull ghcr.io/racstan/progressor-mcp` and restart the app; for the always-running dashboard container, `docker rm -f progressor` and run its command again.

Running `progressor-mcp init` again in a project changes nothing unless something is missing or out of date, so it's safe to run after an update.

## Removing Progressor from a project

In a terminal, in the project's folder:

```bash
progressor-mcp init --remove
```

It shows what it will take out and asks once: the server in `.mcp.json`, the hooks in `.claude/settings.json`, and the Progressor notes in `CLAUDE.md` and `AGENTS.md`. Everything else in those files stays. Your plan in `.progressor/` stays too; delete that folder yourself if you don't want it.

If you added Progressor to an app's MCP settings by hand, remove the `progressor` entry there as well (see [Setup for your app](apps.md) for where each app keeps them). For Claude Code's every-project setup: `claude mcp remove --scope user progressor`.

> **Ask your AI:** *"Remove Progressor from this project with `progressor-mcp init --remove --yes`, and from this app's MCP settings."*

## Removing it from your computer

One command takes out everything Progressor added, in every project it knows and in every app:

```bash
progressor-mcp uninstall
```

It lists what it will do and asks once. It removes the hooks, the notes in `CLAUDE.md` and `AGENTS.md` and the server entries in this folder and in each project on the dashboard; the entries in Claude Code, Claude Desktop, VS Code, Cursor, Windsurf and Codex; and the background process with its start at login. Your own settings, comments and other hooks in those files stay, and so do your plans in `.progressor/`. Add `--delete-settings` to also delete Progressor's own settings folder (`~/.progressor/`, with its list of projects), or `--yes` to skip the question. Last, remove the program itself:

```bash
npm uninstall -g progressor-mcp
```

If you remove the program first, the hooks left behind in a project do nothing and show no error, so nothing breaks in the meantime.

## Working with others

Each person needs Progressor installed once (`npm install -g progressor-mcp`). You can commit `.mcp.json`: the address `init` puts in it works on Windows, macOS and Linux. Each person runs `progressor-mcp init` once in their copy. That tells Claude Code on their computer which folder the project is in, and starts the shared background process.
