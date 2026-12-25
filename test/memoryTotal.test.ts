// Progressor's real memory is every process together: the shared background process and one small relay
// per chat of an app that starts a program (forward.ts). Both `status` and the Servers panel add them up.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeStatus } from "../src/daemon.js";
import { memoryFigures, memoryNote, memorySentence } from "../src/memoryWords.js";
import { announceRelay } from "../src/relayRecord.js";
import { listServers, sessionOfProcess } from "../src/servers.js";
import { tempDir } from "./tmp.js";

const MB = 1_048_576;

describe("the memory note", () => {
  it("says nothing under 50 MB, warns above the budget and above the limit", () => {
    expect(memoryNote(49.9 * MB)).toBeUndefined();
    expect(memoryNote(60 * MB)).toMatch(/above the 50 MB budget/);
    expect(memoryNote(60 * MB)).not.toMatch(/limit/);
    expect(memoryNote(101 * MB)).toMatch(/above the 100 MB limit/);
  });
});

describe("the figures the dashboard shows", () => {
  it("splits Progressor's own memory from the app connectors", () => {
    const f = memoryFigures([{ kind: "background", memory: 48 * MB }, { memory: 0 }, { kind: "relay", memory: 17 * MB }, { kind: "relay", memory: 18 * MB }]);
    expect(f).toEqual({ core: 48 * MB, relays: 35 * MB, relayCount: 2, total: 83 * MB, level: "fits" });
    expect(memorySentence(f)).toBe("within its 50 MB budget");
  });

  it("says when it is over, judging the number as it is shown", () => {
    const at = (mb: number) => memoryFigures([{ kind: "background", memory: mb * MB }]);
    expect(at(50.4).level).toBe("fits"); // shown as 50 MB
    expect(memorySentence(at(66))).toBe("above its 50 MB budget right now");
    expect(memorySentence(at(120))).toBe("above its 100 MB limit");
    expect(memoryFigures([])).toMatchObject({ core: 0, relayCount: 0, level: "fits" });
  });
});

describe("a chat's relay reporting in", () => {
  it("writes a record other lists show as a relay, beating while it runs and removed when it closes", () => {
    const dir = join(tempDir("progressor-relay-"), "servers");
    const relay = announceRelay({ dir, pid: process.pid, root: "/work/app", beatMs: 10_000, version: "1.2.3" });
    const [record] = listServers(dir);
    expect(record).toMatchObject({ pid: process.pid, kind: "relay", root: "/work/app", version: "1.2.3" });
    expect(record!.memory).toBeGreaterThan(0);
    expect(sessionOfProcess(dir, process.pid)).toBeUndefined(); // a relay runs no Session
    relay.close();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("is only a small file write: the relay loads nothing heavy", () => {
    const source = readFileSync(new URL("../src/relayRecord.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/^import (?!type)[^\n]*from "\.\/(servers|dashboard|project)/m); // a type import is erased
  });
});

describe("status in all", () => {
  const base = { pid: 42, port: 4747, version: "1.3.0", memory: 40 * MB, serving: true, startedAt: "x" };
  it("adds the relays to the background process, and judges only the process itself", () => {
    expect(describeStatus({ ...base, sessions: 4, relays: { count: 4, memory: 70 * MB } })).toBe(
      "Served by the background dashboard: http://localhost:4747/, version 1.3.0, process 42, about 40 MB of memory. 4 AI chats are connected. " +
        "4 chat relays use about 70 MB more: Progressor in all is about 110 MB.",
    );
    expect(describeStatus({ ...base, memory: 60 * MB, relays: { count: 1, memory: 15 * MB } })).toMatch(/1 chat relay uses about 15 MB more: Progressor in all is about 75 MB\. The background process is above the 50 MB budget\.$/);
    expect(describeStatus({ ...base, relays: { count: 0, memory: 0 } })).not.toMatch(/relay/);
  });
});
