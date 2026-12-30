// Changing the port of a running dashboard (http.ts, routes/port.ts): it moves at once, what is connected
// to the old port stays connected, and old addresses in projects' settings are answered on.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Dashboard, type DashboardOptions, startDashboard } from "../src/dashboard/http.js";
import { registerProject } from "../src/dashboard/registry.js";
import { runPortCommand } from "../src/portCommand.js";
import { savePort, savedPort } from "../src/port.js";
import { tempDir } from "./tmp.js";

const open: Dashboard[] = [];
const others: Server[] = [];
afterEach(async () => {
  for (const d of open.splice(0)) await d.close();
  for (const s of others.splice(0)) await new Promise((r) => s.close(r));
});

const hold = (port = 0): Promise<number> =>
  new Promise((done, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(port, "127.0.0.1", () => (others.push(s), done((s.address() as { port: number }).port)));
  });
/** Ports nothing uses now. */
async function ports(n: number): Promise<number[]> {
  const found: number[] = [];
  for (let i = 0; i < n; i++) found.push(await hold());
  for (const s of others.splice(0)) await new Promise((r) => s.close(r));
  return found;
}

const start = async (dir: string, more: Partial<DashboardOptions> = {}) => {
  const d = await startDashboard({ registryFile: join(dir, "projects.json"), attempts: 1, hubCheckMs: 100, claudeHome: tempDir(), background: true, ...more });
  open.push(d);
  return d;
};
const answers = async (port: number) =>
  fetch(`http://127.0.0.1:${port}/api/info`, { signal: AbortSignal.timeout(1500) }).then(async (r) => ((await r.json()) as { app?: string }).app === "progressor", () => false);
const until = async (check: () => Promise<boolean>) => {
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await check()) return true;
  return false;
};
const post = (at: number, path: string, body?: unknown, origin = `http://localhost:${at}`) =>
  fetch(`http://127.0.0.1:${at}${path}`, { method: "POST", headers: { origin, "x-progressor": "port", "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

describe("changing the port", () => {
  it("moves the dashboard, keeps open connections, and hands the page's look over once", async () => {
    const dir = tempDir();
    const [a, b] = await ports(2);
    savePort(dir, a!);
    const d = await start(dir);
    expect(d.port).toBe(a);
    const live = await fetch(`http://127.0.0.1:${a}/api/events`);
    const reader = live.body!.getReader();
    await reader.read();

    const res = await post(a!, "/api/port", { port: b, look: { "progressor.theme": "dark", other: "x" } });
    expect([res.status, await res.json()]).toEqual([200, { port: b }]);
    expect(d.port).toBe(b);
    expect(savedPort(dir)).toBe(b);
    expect(await answers(b!)).toBe(true);
    // the chat or page still on the old port goes on, also after the regular check
    await d.refresh();
    expect(await answers(a!)).toBe(true);
    const next = await Promise.race([reader.read(), new Promise((r) => setTimeout(() => r("still open"), 300))]);
    expect(next === "still open" || (next as { done: boolean }).done === false).toBe(true);
    await reader.cancel();

    expect(await (await fetch(`http://127.0.0.1:${b}/api/port/look`)).json()).toEqual({ "progressor.theme": "dark" });
    expect(await (await fetch(`http://127.0.0.1:${b}/api/port/look`)).json()).toEqual({});

    // and back again, onto the port it still answers on
    expect((await post(b!, "/api/port", { port: a })).status).toBe(200);
    expect(d.port).toBe(a);
    expect(await answers(a!)).toBe(true);
  });

  it("refuses a port in use, a bad one, and another site's page, and stays where it was", async () => {
    const dir = tempDir();
    const [a] = await ports(1);
    savePort(dir, a!);
    const d = await start(dir);
    const taken = await hold();
    const refused = await post(a!, "/api/port", { port: taken });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toMatch(/used by another program/);
    expect((await post(a!, "/api/port", { port: 80 })).status).toBe(400);
    expect((await post(a!, "/api/port", { port: 25000 }, "http://evil.example")).status).toBe(403);
    expect([d.port, savedPort(dir)]).toEqual([a, a]);
    expect(await answers(a!)).toBe(true);
  });

  it("can't be done from Settings while PROGRESSOR_PORT decides", async () => {
    const [a, b] = await ports(2);
    await start(tempDir(), { port: a! });
    expect((await post(a!, "/api/port", { port: b })).status).toBe(409);
    expect(await (await fetch(`http://127.0.0.1:${a}/api/port`)).json()).toMatchObject({ port: a, forced: true });
  });

  it("follows a change made with `progressor-mcp port`", async () => {
    const dir = tempDir();
    const [a, b] = await ports(2);
    savePort(dir, a!);
    const d = await start(dir);
    savePort(dir, b!);
    expect(await until(async () => d.port === b)).toBe(true);
    expect(await answers(a!)).toBe(true);
  });
});

describe("old addresses in settings files", () => {
  const project = (dir: string, port: number) => {
    const root = join(dir, "shop");
    mkdirSync(join(root, ".progressor"), { recursive: true });
    writeFileSync(join(root, ".mcp.json"), JSON.stringify({ mcpServers: { progressor: { type: "http", url: `http://localhost:${port}/mcp` } } }));
    return root;
  };

  it("are answered on until they are moved", async () => {
    const dir = tempDir();
    const [now, old] = await ports(2);
    savePort(dir, now!);
    registerProject(project(dir, old!), join(dir, "projects.json"));
    await start(dir, { oldAddresses: true });
    expect(await answers(old!)).toBe(true);
    const view = (await (await fetch(`http://127.0.0.1:${now}/api/port`)).json()) as { others: unknown[] };
    expect(view.others).toEqual([{ port: old, answering: true, usedBy: ["shop"] }]);

    const moved = (await (await post(now!, "/api/port/move")).json()) as { moved: number; view: { others: unknown[] } };
    expect([moved.moved, moved.view.others]).toEqual([1, []]);
    expect(await answers(old!)).toBe(false);
  });

  it("are answered on for a project added later, and never taken from another program", async () => {
    const dir = tempDir();
    const [now, old] = await ports(2);
    savePort(dir, now!);
    await start(dir, { oldAddresses: true });
    expect(await answers(old!)).toBe(false);
    registerProject(project(dir, old!), join(dir, "projects.json"));
    expect(await until(() => answers(old!))).toBe(true);

    const taken = await hold();
    registerProject(project(join(dir, "two"), taken), join(dir, "projects.json"));
    const view = async () => ((await (await fetch(`http://127.0.0.1:${now}/api/port`)).json()) as { others: { port: number; answering: boolean }[] }).others;
    expect(await until(async () => (await view()).some((o) => o.port === taken && !o.answering))).toBe(true);
  });
});

describe("progressor-mcp port", () => {
  const run = async (dir: string, ...args: string[]) => {
    const said: string[] = [];
    const before = process.env.PROGRESSOR_REGISTRY;
    process.env.PROGRESSOR_REGISTRY = join(dir, "projects.json");
    try {
      return { code: await runPortCommand(args, join(dir, "projects.json"), (t) => said.push(t)), text: said.join("\n") };
    } finally {
      process.env.PROGRESSOR_REGISTRY = before;
    }
  };

  it("shows the port and changes it, but not to one in use or a bad one", async () => {
    const dir = tempDir();
    const [free] = await ports(1);
    expect((await run(dir)).text).toContain("http://localhost:23682/");
    expect((await run(dir, String(free))).code).toBe(0);
    expect(savedPort(dir)).toBe(free);
    const taken = await hold();
    expect((await run(dir, String(taken))).text).toMatch(/used by another program/);
    expect((await run(dir, "80")).code).toBe(1);
    expect((await run(dir, "oops")).text).toMatch(/^Usage/);
    expect(savedPort(dir)).toBe(free);
  });
});
