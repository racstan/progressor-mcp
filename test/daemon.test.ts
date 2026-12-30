import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DAEMON_NAME,
  DAEMON_ENV,
  MAX_OLD_SPACE_MB,
  daemonFiles,
  describeStatus,
  launcherSource,
  loginItem,
  nodeArgs,
  parseDaemonArgs,
  parseStartArgs,
  privateFromSmaps,
  vbsQuote,
} from "../src/daemon.js";
import { tempDir } from "./tmp.js";

const win = {
  platform: "win32" as const,
  home: "C:\\Users\\Ada",
  appData: "C:\\Users\\Ada\\AppData\\Roaming",
  node: "C:\\Program Files\\nodejs\\node.exe",
  dir: "C:\\Users\\Ada\\.progressor",
  name: DAEMON_NAME,
};
const mac = { platform: "darwin" as const, home: "/Users/ada", uid: 501, node: "/usr/local/bin/node", dir: "/Users/ada/.progressor", name: DAEMON_NAME };
const linux = { platform: "linux" as const, home: "/home/ada", node: "/usr/bin/node", dir: "/home/ada/.progressor", name: DAEMON_NAME };

describe("the background dashboard's files", () => {
  it("live beside the project list", () => {
    const f = daemonFiles("/home/ada/.progressor/projects.json");
    expect(f.dir).toMatch(/\.progressor$/);
    expect(f.state).toMatch(/daemon\.json$/);
    expect(f.log).toMatch(/daemon\.log$/);
    expect(f.launcher).toMatch(/daemon-launch\.mjs$/);
  });

  it("start node with a small memory cap and the launcher", () => {
    expect(MAX_OLD_SPACE_MB).toBeLessThanOrEqual(64);
    expect(nodeArgs("/x/daemon-launch.mjs")).toEqual([`--max-old-space-size=${MAX_OLD_SPACE_MB}`, "--max-semi-space-size=1", "--optimize-for-size", "--v8-pool-size=1", "/x/daemon-launch.mjs"]);
  });

  it("run with one libuv worker thread: on Windows each of the usual four commits 8 MB (memory rule s11)", () => {
    expect(DAEMON_ENV).toEqual({ UV_THREADPOOL_SIZE: "1" });
  });

  it("has a launcher that runs the Progressor daemon.json names, with the folder's project list", () => {
    const src = launcherSource();
    expect(src).toContain("daemon.json");
    expect(src).toContain("PROGRESSOR_REGISTRY");
    expect(src).toContain('"daemon", "run"');
    expect(src).toContain("existsSync");
  });
});

describe("the launcher's port", () => {
  /** What a Progressor started by the launcher finds in its environment. */
  const env = (state: object, kept?: string, own: Record<string, string> = {}) => {
    const dir = tempDir();
    const cli = join(dir, "cli.mjs");
    writeFileSync(cli, "console.log(JSON.stringify([process.env.PROGRESSOR_PORT, process.env.PROGRESSOR_PORT_SAVED]))");
    writeFileSync(join(dir, "launch.mjs"), launcherSource());
    writeFileSync(join(dir, "daemon.json"), JSON.stringify({ cli, ...state }));
    if (kept) writeFileSync(join(dir, "port"), kept);
    const { PROGRESSOR_PORT: _p, PROGRESSOR_PORT_SAVED: _s, ...rest } = process.env;
    return JSON.parse(execFileSync(process.execPath, [join(dir, "launch.mjs")], { encoding: "utf8", env: { ...rest, ...own } }));
  };

  it("is the kept one, else daemon.json's, and is marked as saved; a person's PROGRESSOR_PORT wins", () => {
    expect(env({ port: 4747 }, "25000\n")).toEqual(["25000", "1"]);
    expect(env({ port: 4747 })).toEqual(["4747", "1"]);
    expect(env({ port: 4747 }, "25000\n", { PROGRESSOR_PORT: "4800" })).toEqual(["4800", null]);
    expect(env({})).toEqual([null, null]);
  });
});

describe("starting at login on Windows", () => {
  const plan = loginItem(win);
  const startup = "C:\\Users\\Ada\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\progressor-dashboard.vbs";

  it("puts a script in the Startup folder that runs node with no window, needing no admin rights", () => {
    expect(plan.kind).toBe("startup");
    expect(plan.files.map((f) => f.path)).toEqual([startup]);
    const vbs = plan.files[0]!.content;
    expect(vbs).toContain('Set shell = CreateObject("WScript.Shell")');
    expect(vbs).toContain('shell.Run');
    expect(vbs).toContain('""C:\\Program Files\\nodejs\\node.exe""');
    expect(vbs).toContain(`--max-old-space-size=${MAX_OLD_SPACE_MB}`);
    expect(vbs).toContain('.Environment("Process")("UV_THREADPOOL_SIZE") = "1"');
    expect(vbs).toMatch(/, 0, False\r?\n/);
  });

  it("runs nothing else: Task Scheduler refuses logon tasks to people who aren't admins", () => {
    expect(plan.run).toEqual([]);
    expect(plan.fallback).toBeUndefined();
    expect(plan.startsItself).toBe(false);
    expect(JSON.stringify(plan.run)).not.toContain("schtasks");
  });

  it("removes the Startup script, and a task by that name left from an earlier build, if any", () => {
    expect(plan.remove.files).toEqual([startup]);
    expect(plan.remove.run).toEqual([{ command: "schtasks", args: ["/Delete", "/TN", "progressor-dashboard", "/F"] }]);
  });

  it("finds the Startup folder under the home folder when APPDATA isn't set", () => {
    const { appData: _none, ...rest } = win;
    expect(loginItem(rest).files[0]!.path).toBe(startup);
  });

  it("quotes for VBScript by doubling quotes", () => {
    expect(vbsQuote('a "b" c')).toBe('"a ""b"" c"');
  });
});

describe("starting at login on macOS", () => {
  const plan = loginItem(mac);
  const plist = plan.files[0]!;

  it("writes a LaunchAgent for this user that starts at login", () => {
    expect(plist.path).toBe("/Users/ada/Library/LaunchAgents/com.progressor.dashboard.plist");
    expect(plist.content).toContain("<key>Label</key>\n  <string>com.progressor.dashboard</string>");
    expect(plist.content).toContain("<string>/usr/local/bin/node</string>");
    expect(plist.content).toContain(`<string>--max-old-space-size=${MAX_OLD_SPACE_MB}</string>`);
    expect(plist.content).toContain("<key>EnvironmentVariables</key>\n  <dict>\n    <key>UV_THREADPOOL_SIZE</key>\n    <string>1</string>\n  </dict>");
    expect(plist.content).toContain("<string>/Users/ada/.progressor/daemon-launch.mjs</string>");
    expect(plist.content).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(plist.content).toContain("/Users/ada/.progressor/daemon.log");
  });

  it("loads it now, with the older launchctl as a fallback", () => {
    expect(plan.run).toEqual([{ command: "launchctl", args: ["bootstrap", "gui/501", plist.path] }]);
    expect(plan.startsItself).toBe(true);
    expect(plan.fallback!.run).toEqual([{ command: "launchctl", args: ["load", "-w", plist.path] }]);
  });

  it("unloads and removes it", () => {
    expect(plan.remove.run).toEqual([{ command: "launchctl", args: ["bootout", "gui/501/com.progressor.dashboard"] }]);
    expect(plan.remove.files).toEqual([plist.path]);
  });

  it("escapes paths for XML", () => {
    const odd = loginItem({ ...mac, node: "/opt/a&b/node" });
    expect(odd.files[0]!.content).toContain("<string>/opt/a&amp;b/node</string>");
  });
});

describe("starting at login on Linux", () => {
  const plan = loginItem(linux);
  const unit = plan.files[0]!;

  it("writes a systemd user unit", () => {
    expect(unit.path).toBe("/home/ada/.config/systemd/user/progressor-dashboard.service");
    expect(unit.content).toContain(`ExecStart="/usr/bin/node" "--max-old-space-size=${MAX_OLD_SPACE_MB}" "--max-semi-space-size=1" "--optimize-for-size" "--v8-pool-size=1" "/home/ada/.progressor/daemon-launch.mjs"`);
    expect(unit.content).toContain("Environment=UV_THREADPOOL_SIZE=1");
    expect(unit.content).toContain("WantedBy=default.target");
    expect(unit.content).toContain("Restart=on-failure");
  });

  it("enables and starts it for this user", () => {
    expect(plan.run).toEqual([
      { command: "systemctl", args: ["--user", "daemon-reload"] },
      { command: "systemctl", args: ["--user", "enable", "--now", "progressor-dashboard.service"] },
    ]);
    expect(plan.startsItself).toBe(true);
  });

  it("falls back to an XDG autostart entry", () => {
    const fb = plan.fallback!;
    expect(fb.files[0]!.path).toBe("/home/ada/.config/autostart/progressor-dashboard.desktop");
    expect(fb.files[0]!.content).toContain("[Desktop Entry]");
    expect(fb.files[0]!.content).toContain(`Exec=env UV_THREADPOOL_SIZE=1 "/usr/bin/node" "--max-old-space-size=${MAX_OLD_SPACE_MB}" "--max-semi-space-size=1" "--optimize-for-size" "--v8-pool-size=1" "/home/ada/.progressor/daemon-launch.mjs"`);
    expect(fb.startsItself).toBe(false);
  });

  it("disables and removes both", () => {
    expect(plan.remove.run).toEqual([
      { command: "systemctl", args: ["--user", "disable", "--now", "progressor-dashboard.service"] },
      { command: "systemctl", args: ["--user", "daemon-reload"] },
    ]);
    expect(plan.remove.files).toEqual([unit.path, "/home/ada/.config/autostart/progressor-dashboard.desktop"]);
  });

  it("follows XDG_CONFIG_HOME", () => {
    expect(loginItem({ ...linux, configHome: "/cfg" }).files[0]!.path).toBe("/cfg/systemd/user/progressor-dashboard.service");
  });

  it("uses a test name everywhere it is given", () => {
    const t = loginItem({ ...linux, name: "progressor-dashboard-test" });
    expect(t.files[0]!.path).toContain("progressor-dashboard-test.service");
    expect(loginItem({ ...mac, name: "progressor-dashboard-test" }).files[0]!.path).toContain("com.progressor.dashboard-test.plist");
    expect(loginItem({ ...win, name: "progressor-dashboard-test" }).files[0]!.path).toMatch(/\\progressor-dashboard-test\.vbs$/);
  });
});

describe("the daemon command's words", () => {
  it("reads the subcommand and options", () => {
    expect(parseDaemonArgs(["start"])).toEqual({ action: "start" });
    expect(parseDaemonArgs(["install", "--name", "progressor-dashboard-test"])).toEqual({ action: "install", name: "progressor-dashboard-test" });
    expect(parseDaemonArgs([])).toEqual({ action: "help" });
    expect(parseDaemonArgs(["--help"])).toEqual({ action: "help" });
    expect(parseDaemonArgs(["frobnicate"])).toEqual({ action: "unknown", word: "frobnicate" });
  });

  it("says plainly whether it runs, and how big it is", () => {
    expect(describeStatus(undefined)).toBe("The background dashboard is not running.");
    expect(
      describeStatus({ pid: 42, port: 4747, version: "1.3.0", memory: 69 * 1_048_576, serving: true, startedAt: "2026-11-07T10:00:00.000Z" }),
    ).toBe("Served by the background dashboard: http://localhost:4747/, version 1.3.0, process 42, about 69 MB of memory.");
    const base = { pid: 42, port: 4747, version: "1.3.0", memory: 30 * 1_048_576, serving: true, startedAt: "x" };
    expect(describeStatus({ ...base, sessions: 2 })).toBe(
      "Served by the background dashboard: http://localhost:4747/, version 1.3.0, process 42, about 30 MB of memory. 2 AI chats are connected.",
    );
    expect(describeStatus({ ...base, sessions: 1 })).toMatch(/ 1 AI chat is connected\.$/);
    expect(describeStatus({ ...base, sessions: 0 })).toMatch(/ No AI chat is open right now\.$/);
    expect(describeStatus({ pid: 42, port: 4747, version: "1.2.0", memory: 31.2 * 1_048_576, serving: false, startedAt: "x" })).toBe(
      "The background dashboard is running (version 1.2.0, process 42, about 31 MB of memory). Another Progressor process serves http://localhost:4747/ right now; this one takes over when it closes.",
    );
  });
});

describe("the process's own memory", () => {
  it("adds up its private pages on Linux, from /proc/<pid>/smaps_rollup", () => {
    const rollup = "55d0-7ffd ---p 00000000 00:00 0 [rollup]\nRss:               69000 kB\nShared_Clean:      30000 kB\nPrivate_Clean:      1200 kB\nPrivate_Dirty:     30744 kB\nSwap:                  0 kB\n";
    expect(privateFromSmaps(rollup)).toBe((1200 + 30744) * 1024);
  });

  it("says nothing when the file has no private lines", () => {
    expect(privateFromSmaps("Rss: 100 kB\n")).toBeUndefined();
    expect(privateFromSmaps("")).toBeUndefined();
  });
});

describe("the plain start, stop and status commands", () => {
  it("runs in this terminal by default, and in the background or at login when asked", () => {
    expect(parseStartArgs("start", [])).toEqual({ action: "foreground" });
    expect(parseStartArgs("start", ["--background"])).toEqual({ action: "start" });
    expect(parseStartArgs("start", ["--at-login"])).toEqual({ action: "install" });
    expect(parseStartArgs("start", ["--at-login", "--name", "progressor-test"])).toEqual({ action: "install", name: "progressor-test" });
  });

  it("stops it, and stops starting it at login when asked", () => {
    expect(parseStartArgs("stop", [])).toEqual({ action: "stop" });
    expect(parseStartArgs("stop", ["--at-login"])).toEqual({ action: "uninstall" });
    expect(parseStartArgs("status", [])).toEqual({ action: "status" });
  });

  it("shows help, and refuses options it does not know", () => {
    expect(parseStartArgs("start", ["--help"])).toEqual({ action: "help" });
    expect(parseStartArgs("status", ["-h"])).toEqual({ action: "help" });
    expect(parseStartArgs("start", ["--frobnicate"])).toEqual({ action: "unknown", word: "--frobnicate" });
    expect(parseStartArgs("status", ["--at-login"])).toEqual({ action: "unknown", word: "--at-login" });
    expect(parseStartArgs("start", ["--at-login", "--background"])).toEqual({ action: "unknown", word: "--background" });
  });
});
