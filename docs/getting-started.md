# Getting started

This page takes you from nothing to watching your AI work, in about five minutes. You don't need to know how to code.

## 1. Install Node.js

Progressor runs on Node.js. To check whether you have it, open a terminal (on Windows: **Terminal** or **PowerShell** from the Start menu; on macOS: **Terminal**) and type:

```bash
node --version
```

If it prints `v22` or a higher number, you're set. If it prints an older version or an error, install the **LTS** version from [nodejs.org](https://nodejs.org), then close and reopen the terminal.

> **Ask your AI:** *"Check whether Node.js 22 or later is installed, and if not, tell me how to install it on my computer."*

## 2. Start Progressor

Progressor is one small program that runs on its own and serves the dashboard and every AI app. In the terminal:

```bash
npm install -g progressor-mcp
progressor-mcp start --at-login
```

It starts now and every time you log in. `progressor-mcp status` says whether it runs, and `progressor-mcp stop` stops it. If you'd rather your AI did this too, skip ahead: the paste below includes it.

## 3. Let your AI set up your project

Open your project in your AI app, and paste this into the chat:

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

Your AI may ask your permission to run each command: say yes. If your AI can't run commands or change settings, follow [Setup for your app](apps.md) yourself instead; it takes a minute.

If you use Claude Desktop (the chat app), the same `progressor-mcp init` command sets it up too. Claude Desktop works on one project folder, the one you ran it in; your AI can still reach your other projects by naming them.

## 4. Restart the app

Close your AI app and open it again in the same project. If it asks whether to allow or trust a server called `progressor`, allow it. Then ask:

> *"Is Progressor working?"*

Your AI calls Progressor and tells you it's ready, with a link to the dashboard.

## 5. Open the dashboard

Open the link your AI gave you, usually **http://localhost:23682**. Keep it beside your AI's window, or in a browser tab. It's empty for now: it fills in as soon as your AI plans something.

## 6. Ask for something

Tell your AI what you want, in your own words:

> *"Add a contact form to the home page that emails me the message."*

Your AI looks at your project, plans the work as a **goal** with a few **tasks**, shows you the plan, and starts. On the dashboard you'll see the goal appear, the tasks tick off one by one, and a line saying what the AI is doing right now.

That's it. From here, just keep talking to your AI as you normally would. [Using Progressor](using.md) explains what you'll see along the way, and [the dashboard guide](dashboard.md) explains everything on the page.

## If something didn't work

See [Troubleshooting](troubleshooting.md): each problem there has a line you can paste to your AI to fix it.
