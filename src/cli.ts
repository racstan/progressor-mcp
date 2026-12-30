#!/usr/bin/env node
// `progressor-mcp` (no command) connects an app that starts MCP servers on stdio to the one shared Progressor process
// (forward.ts), starting it if needed; `progressor-mcp serve` runs the MCP server in this process instead.
// `progressor-mcp hook <event>` is the Claude Code
// hook: it reads the hook's JSON on stdin, prints text for the Agent's context and exits.
// `progressor-mcp uninstall [folder]` takes out everything Progressor added on this computer.
// `progressor-mcp dashboard [folder]` opens the dashboard on a Workspace with no Agent running.
// `progressor-mcp init [folder]` sets a project up for Progressor and Claude Code.
// `progressor-mcp start [--background|--at-login]`, `status` and `stop [--at-login]` run Progressor on its
// own: one process for the dashboard and every AI app (daemonCommand.ts). `daemon <...>` is the older spelling.
// `progressor-mcp sync <connect|off|status|link|unlink>` keeps plans in one private git repo across computers.
// `progressor-mcp port [number]` shows or changes the port Progressor answers on (port.ts).
// `progressor-mcp --version` prints the version, for bug reports.
// Each part is loaded only when needed, so the hook (which runs on every prompt) starts fast.
if (process.argv[2] === "--version" || process.argv[2] === "-v") {
  const { VERSION } = await import("./paths.js");
  console.log(VERSION);
} else if (process.argv[2] === "hook") {
  const { runHook } = await import("./hooks.js");
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const out = runHook({ event: process.argv[3], input, env: process.env });
  if (out) process.stdout.write(`${out}\n`);
  if (process.argv[3] === "session-start") {
    // a chat starting in a project that uses the shared process starts it if needed (forwardCommand.ts)
    const { ensureHubFor } = await import("./forwardCommand.js");
    let folder = process.env.CLAUDE_PROJECT_DIR;
    try {
      const cwd = (JSON.parse(input) as { cwd?: unknown }).cwd;
      if (!folder && typeof cwd === "string") folder = cwd;
    } catch {
      // no folder from the input
    }
    await ensureHubFor(folder, process.env).catch(() => undefined);
  }
} else if (process.argv[2] === "init") {
  const { runInitCommand } = await import("./initCommand.js");
  process.exit(await runInitCommand(process.argv.slice(3)));
} else if (process.argv[2] === "uninstall") {
  const { runUninstall } = await import("./uninstallCommand.js");
  process.exit(await runUninstall(process.argv.slice(3)));
} else if (process.argv[2] === "dashboard") {
  const { runDashboardCommand } = await import("./dashboardCommand.js");
  process.exit(await runDashboardCommand(process.argv.slice(3)));
} else if (process.argv[2] === "start" || process.argv[2] === "stop" || process.argv[2] === "status") {
  const { runStartCommand } = await import("./daemonCommand.js");
  process.exit(await runStartCommand(process.argv[2], process.argv.slice(3)));
} else if (process.argv[2] === "daemon") {
  const { runDaemonCommand } = await import("./daemonCommand.js");
  // `daemon run` (the background process itself) returns only once it has been stopped
  process.exit(await runDaemonCommand(process.argv.slice(3)));
} else if (process.argv[2] === "port") {
  const { runPortCommand } = await import("./portCommand.js");
  process.exit(await runPortCommand(process.argv.slice(3)));
} else if (process.argv[2] === "sync") {
  const { runSyncCommand } = await import("./syncCommand.js");
  process.exit(await runSyncCommand(process.argv.slice(3)));
} else if (process.argv[2] === "serve" || process.env.PROGRESSOR_DASHBOARD === "off" || process.env.PROGRESSOR_CONTAINER) {
  // `serve`, or no shared dashboard to use: the MCP server in this process, as before 1.7
  await import("./serve.js");
} else {
  // The fallback for apps that can only start a program: apps that can connect by address use
  // its address directly. Every chat shares one process (memory rule s11), so this one
  // only passes the app's messages to it (forward.ts), starting it when it isn't running. Only if that can't be done does this process serve by itself.
  const { forwardFromStdio } = await import("./forwardCommand.js");
  if ((await forwardFromStdio()) === "no hub") await import("./serve.js");
  else process.exit(0);
}
