import { describe, expect, it } from "vitest";
import { describeReport, memoryReport, parsePsList, parseWindowsList, progressorKind, progressorProcesses } from "../src/memoryUse.js";

const MB = 1_048_576;

describe("progressorKind", () => {
  it("tells the background process, chat servers, hooks and other commands apart", () => {
    expect(progressorKind(`"C:\\Program Files\\nodejs\\node.exe" "--max-old-space-size=96" "C:\\Users\\me\\.progressor\\daemon-launch.mjs"`)).toBe("background");
    expect(progressorKind(`"node" "C:\\Users\\me\\AppData\\Roaming\\npm\\\\node_modules\\progressor-mcp\\dist\\cli.js" `)).toBe("chat");
    expect(progressorKind("node /usr/lib/node_modules/progressor-mcp/dist/cli.js hook prompt")).toBe("hook");
    expect(progressorKind("node /usr/lib/node_modules/progressor-mcp/dist/cli.js daemon run")).toBe("background");
    expect(progressorKind("node /usr/lib/node_modules/progressor-mcp/dist/cli.js daemon status")).toBe("command");
    expect(progressorKind("node /usr/lib/node_modules/progressor-mcp/dist/cli.js dashboard .")).toBe("dashboard");
    expect(progressorKind("node /usr/lib/node_modules/progressor-mcp/dist/cli.js forward")).toBe("forwarder");
    expect(progressorKind("npm exec progressor-mcp")).toBe("chat");
    expect(progressorKind("node /home/me/code/Progressor/dist/cli.js")).toBe("chat");
    expect(progressorKind("/home/me/.cache/uv/progressor_mcp/app/dist/cli.js hook start")).toBe("hook");
  });

  it("leaves other programs out, even ones run from the Progressor checkout", () => {
    expect(progressorKind("node C:\\Programming\\Progressor\\node_modules\\vitest\\vitest.mjs run")).toBeUndefined();
    expect(progressorKind("code --folder C:\\Programming\\Progressor")).toBeUndefined();
  });
});

describe("parsing the system's process lists", () => {
  it("reads PowerShell's JSON, one row or many", () => {
    const one = parseWindowsList(JSON.stringify({ ProcessId: 4, CommandLine: "node progressor-mcp", PrivatePageCount: 5 * MB }));
    expect(one).toEqual([{ pid: 4, command: "node progressor-mcp", memory: 5 * MB }]);
    const many = parseWindowsList(JSON.stringify([{ ProcessId: 1, CommandLine: "a", PrivatePageCount: 1 }, { ProcessId: 2, CommandLine: null }]));
    expect(many.map((p) => p.pid)).toEqual([1]);
    expect(parseWindowsList("")).toEqual([]);
  });

  it("reads ps lines, with rss in KB", () => {
    expect(parsePsList("  12  2048 node /x/progressor-mcp/dist/cli.js\nbad line\n")).toEqual([{ pid: 12, memory: 2 * MB, command: "node /x/progressor-mcp/dist/cli.js" }]);
  });
});

describe("memoryReport", () => {
  const list = [
    { pid: 1, command: "node /x/progressor-mcp/dist/cli.js daemon run", memory: 30 * MB },
    { pid: 2, command: "node /x/progressor-mcp/dist/cli.js", memory: 15 * MB },
    { pid: 3, command: "node something-else.js", memory: 500 * MB },
    { pid: 9, command: "node /x/progressor-mcp/dist/cli.js", memory: 15 * MB },
  ];

  it("adds up every Progressor process, leaving out others and the measuring process", () => {
    const r = memoryReport(progressorProcesses(list, [9]));
    expect(r.processes.map((p) => p.pid)).toEqual([1, 2]);
    expect(r.total).toBe(45 * MB);
    expect(r.verdict).toBe("fits");
    expect(describeReport(r)).toContain("Within the 50 MB budget.");
  });

  it("says when the budget or the limit is passed", () => {
    expect(memoryReport(progressorProcesses(list)).verdict).toBe("over budget");
    const big = [...list, { pid: 4, command: "node progressor-mcp", memory: 60 * MB }];
    const r = memoryReport(progressorProcesses(big));
    expect(r.verdict).toBe("over limit");
    expect(describeReport(r)).toContain("Over the 100 MB limit.");
  });
});
