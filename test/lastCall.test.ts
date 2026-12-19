import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { announceServer, lastCallOf, noteCall } from "../src/servers.js";
import { tempDir } from "./tmp.js";

describe("each chat's last tool call", () => {
  it("is written into the server record with the heartbeat and read back", () => {
    const dir = tempDir("progressor-calls-");
    const at = Date.now() - 1000;
    noteCall("s-call-1", at);
    const rec = announceServer({ kind: "session", root: dir, session: "s-call-1" }, { dir, pid: process.pid, version: "t", onStop: () => undefined, beatMs: 1_000_000, pollMs: 1_000_000 });
    const written = JSON.parse(readFileSync(join(dir, `${process.pid}.json`), "utf8"));
    expect(written.calls["s-call-1"]).toBe(at);
    expect(lastCallOf(dir, "s-call-1")).toBe(at);
    expect(lastCallOf(dir, "s-nobody")).toBeUndefined();
    rec.close();
  });
});
