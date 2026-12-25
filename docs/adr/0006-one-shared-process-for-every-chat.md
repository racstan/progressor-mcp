# One shared process serves every chat

Progressor has to fit in 50 MB of memory, and must never use more than 100 MB. Since 2026-12-25 the forwarders of apps without HTTP are counted separately. Each Node process costs 20 to 40 MB before it does any work. One server per chat, plus a Node process for every hook, came to about 400 MB with four chats. So the background dashboard also answers MCP at `/mcp` over Streamable HTTP, and every chat connects to that one process.

- **A chat is an MCP session.** Each MCP session gets its own Session (a fresh `s-xxxxxx`), its own Project and its own tool server inside the shared process. This changes ADR 0003 for these chats.
  - A chat is live while its event stream is open, or while it has made a request in the last 2 hours.
  - Two minutes after the stream drops with no new request, the chat ends and its Claims are released.
  - The process's `servers/<pid>.json` record lists its live chats, so a pid with several Sessions is judged correctly.
- **The folder** comes from these places, in order:
  1. `?root=` in the address. `init` writes it to Claude Code's local entry for the folder on this computer.
  2. The app's MCP roots.
  3. `?pin=`, which the forwarder sends for `PROGRESSOR_ROOT`: the folder for when the app has none open. A connection that serves chats in different folders (Claude Desktop starts one for its whole Code tab, client name `local-agent-mode-…`) doesn't use it.
  4. If none says, the chat is not tied to a project, and nothing is written for it unless a call names its `project`. That project then counts as the chat's own, so nothing is marked as changed from elsewhere.

  The shared `.mcp.json` gets the plain address, which is the same on every computer.
- **Hooks:**
  - The prompt and stop hooks are Claude Code HTTP hooks that post to `/hook/<event>`.
  - The session-start hook stays a command, because Claude Code allows only commands there. It also starts the background process when it isn't running.
- **Apps without HTTP MCP** still start `progressor-mcp` on stdio. That command is now a small forwarder to the shared process, about 17 MB (Node alone takes 15; a native one was not worth building and shipping for three systems), which starts the process if needed. Only if that fails does it serve by itself, as before.
- **No shared process** (`PROGRESSOR_DASHBOARD=off`, or inside a container): `init` writes the old setup, a command server and command hooks.
- **The process is kept small:**
  - a 64 MB heap cap, a 1 MB young generation and `--optimize-for-size`;
  - one libuv thread, since each one commits an 8 MB stack on Windows;
  - the update check runs in a short child process;
  - one plan text cache for the whole process;
  - a minified bundle (`scripts/build-server.mjs`).

  `node scripts/memory.mjs --check` measures the process with 4 chats and 34 listed projects. CI runs it on Linux and Windows.
