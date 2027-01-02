import { describe, expect, it } from "vitest";
import { runningList } from "../src/ui/runningList.js";

interface Row { pid: number; kind: "session" | "dashboard" | "background" | "relay"; name: string; session?: string; shared?: boolean }
const background: Row = { pid: 1, kind: "background", name: "home" };
const chat = (session: string, pid = 1): Row => ({ pid, kind: "session" as const, name: session, session, shared: true });
const relay = (pid: number): Row => ({ pid, kind: "relay" as const, name: "rachitgo" });

describe("what Settings › Memory lists as running", () => {
  it("lists one process with its chats under it, and no app connectors", () => {
    const list = runningList([background, relay(8), chat("a"), relay(9), chat("b")]);
    expect(list).toHaveLength(1);
    expect(list[0]!.process).toBe(background);
    expect(list[0]!.chats.map((c) => c.session)).toEqual(["a", "b"]);
  });

  it("keeps a process of its own for a chat that runs one, and for the dashboard command", () => {
    const own: Row = { pid: 2, kind: "session" as const, name: "old", session: "s" };
    const command: Row = { pid: 3, kind: "dashboard" as const, name: "folder" };
    expect(runningList([own, background, command, chat("a")]).map((r) => [r.process.pid, r.chats.length])).toEqual([[1, 1], [2, 0], [3, 0]]);
  });

  it("is empty when nothing runs", () => {
    expect(runningList([])).toEqual([]);
  });
});
