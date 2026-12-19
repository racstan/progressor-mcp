import { createServer as createHttp } from "node:http";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeEach, describe, expect, it } from "vitest";
import { runForwarder } from "../src/forward.js";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { tempDir } from "./tmp.js";

let client: Client;
let project: Project;
beforeEach(async () => {
  project = new Project({ root: tempDir("progressor-consistent-"), session: { id: "s-a", pid: process.pid } });
  const server = createServer(project);
  const [c, s] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(s), client.connect(c)]);
});
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError ?? false };
}

describe("add_goal with done", () => {
  it("takes hand_tests and check in the same call, and waits on the manual tests", async () => {
    const r = await call("add_goal", {
      title: "Old work",
      done: true,
      tasks: [{ title: "Did it", done: true }],
      hand_tests: ["Open the page", "[high] Click save"],
      check: ["The Save button on the Settings page"],
    });
    expect(r.isError).toBe(false);
    const goal = project.roadmap().goal("old-work")!;
    expect(goal.status).toBe("testing");
    expect(goal.check).toEqual(["The Save button on the Settings page"]);
    expect(project.plan("old-work").handTests.map((h) => [h.text, h.priority])).toEqual([
      ["Open the page", "normal"],
      ["Click save", "high"],
    ]);
  });

  it("stays done with no manual tests", async () => {
    await call("add_goal", { title: "Old work", done: true, tasks: [{ title: "Did it", done: true }] });
    expect(project.roadmap().goal("old-work")!.status).toBe("done");
  });
});

describe("hand_tests everywhere a list is taken", () => {
  it("add_small_fix takes hand_tests", async () => {
    const r = await call("add_small_fix", { title: "Typo", hand_tests: ["Read the heading", "Reload"] });
    expect(r.isError).toBe(false);
    expect(project.plan("small-fixes").handTests.map((h) => h.text)).toEqual(["Read the heading", "Reload"]);
  });
  it("add_tasks still takes the single hand_test", async () => {
    await call("add_goal", { title: "G", claim: true });
    await call("add_tasks", { tasks: [{ title: "A", hand_test: "One", hand_tests: ["Two"] }] });
    expect(project.plan("g").handTests.map((h) => h.text)).toEqual(["One", "Two"]);
  });
});

describe("the forwarder retries a reset connection once", () => {
  async function run(resets: number) {
    let posts = 0;
    const http = createHttp((req, res) => {
      if (req.url === "/api/info") {
        res.setHeader("content-type", "application/json");
        return void res.end(JSON.stringify({ app: "progressor", mcp: "/mcp" }));
      }
      req.resume();
      req.on("end", () => {
        posts++;
        if (posts <= resets) return void req.socket.destroy();
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 7, result: { ok: true } }));
      });
    });
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    const port = (http.address() as { port: number }).port;
    const input = new PassThrough();
    const output = new PassThrough();
    let out = "";
    output.on("data", (d) => (out += d));
    void runForwarder({ input, output, port, root: undefined, startHub: async () => false });
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" })}\n`);
    for (let i = 0; i < 100 && !out.includes("\n"); i++) await new Promise((r) => setTimeout(r, 25));
    input.end();
    http.close();
    return { out, posts };
  }

  it("answers after one reset", async () => {
    const { out, posts } = await run(1);
    expect(posts).toBe(2);
    expect(out).toContain('"ok":true');
  });

  it("reports a second reset as an error", async () => {
    const { out, posts } = await run(2);
    expect(posts).toBe(2);
    expect(out).toContain("could not be reached");
  });
});
