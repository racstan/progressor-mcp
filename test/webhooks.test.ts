// Webhooks (webhooks.ts): signed JSON sent to the addresses set in Settings › Webhooks, against a
// local stub server on a random port. No real outside service is ever called.
import { createHmac } from "node:crypto";
import { type IncomingHttpHeaders, type Server, createServer } from "node:http";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { type Look, eventsBetween } from "../src/events.js";
import { Project } from "../src/project.js";
import { readSettings, writeSettings } from "../src/settings.js";
import {
  type Webhook,
  deliver,
  isWebhookUrl,
  newWebhook,
  sendTestWebhook,
  sendWebhooks,
  signature,
  webhookPayload,
} from "../src/webhooks.js";
import { tempDir } from "./tmp.js";

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

/** A local server that answers with the statuses given in turn (then 200), and keeps what it got. */
async function stub(statuses: number[] = []): Promise<{ url: string; got: Received[]; close: () => Promise<void> }> {
  const got: Received[] = [];
  const answers = [...statuses];
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      got.push({ headers: req.headers, body });
      res.writeHead(answers.shift() ?? 200).end("ok");
    });
  });
  for (;;) {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const listening = await new Promise<boolean>((resolve) => {
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => resolve(true));
    });
    if (listening) return { url: `http://127.0.0.1:${port}/hook`, got, close: () => new Promise((r) => server.close(() => r())) };
  }
}

const stubs: { close: () => Promise<void> }[] = [];
const open = async (statuses?: number[]) => {
  const s = await stub(statuses);
  stubs.push(s);
  return s;
};
afterEach(async () => {
  for (const s of stubs.splice(0)) await s.close();
});

const noWait = async () => undefined;
const event = (kind: "goalFinished" | "taskStarted" | "question" | "checkFailed" | "handTest", key = `${kind}/p/g`) => ({
  kind,
  key,
  project: { id: "p", name: "Shop" },
  goal: { id: "g", title: "Login page" },
  ...(kind === "taskStarted" ? { task: { id: "t2", title: "Form" } } : {}),
});
const NOW = new Date("2026-12-11T15:30:12.000Z");
const verify = (secret: string, r: Received) =>
  r.headers["x-progressor-signature-256"] === `sha256=${createHmac("sha256", secret).update(r.body).digest("hex")}`;

describe("a webhook", () => {
  it("gets a secret nobody can guess and every event switched on", () => {
    const a = newWebhook("https://example.com/hook");
    const b = newWebhook("https://example.com/hook");
    expect(a.secret).toMatch(/^[0-9a-f]{48}$/);
    expect(a.secret).not.toBe(b.secret);
    expect(a.id).not.toBe(b.id);
    expect(Object.values(a.events).every(Boolean)).toBe(true);
    expect(Object.keys(a.events).sort()).toEqual(["checkFailed", "goalFinished", "handTest", "question", "taskStarted"]);
  });

  it("takes only http and https addresses", () => {
    expect(isWebhookUrl("https://hooks.slack.com/services/x")).toBe(true);
    expect(isWebhookUrl("http://192.168.1.20:5678/webhook/abc")).toBe(true);
    expect(isWebhookUrl("file:///etc/passwd")).toBe(false);
    expect(isWebhookUrl("javascript:alert(1)")).toBe(false);
    expect(isWebhookUrl("not a url")).toBe(false);
    expect(isWebhookUrl("")).toBe(false);
  });

  it("says what happened as JSON with a line of text, a link to the goal and the task", () => {
    const body = webhookPayload(event("taskStarted"), "http://localhost:4747", NOW);
    expect(body).toMatchObject({
      event: "task.started",
      sentAt: NOW.toISOString(),
      project: { id: "p", name: "Shop" },
      goal: { id: "g", title: "Login page", url: "http://localhost:4747/?project=p#/goal/g" },
      task: { id: "t2", title: "Form" },
    });
    expect(body.text).toMatch(/Form/);
    expect(body.text).toMatch(/Login page/);
    expect(webhookPayload(event("goalFinished"), "http://localhost:4747", NOW).event).toBe("goal.finished");
    expect(webhookPayload(event("question"), "http://localhost:4747", NOW).event).toBe("question.waiting");
    expect(webhookPayload(event("checkFailed"), "http://localhost:4747", NOW).event).toBe("check.failed");
    expect(webhookPayload(event("handTest"), "http://localhost:4747", NOW).event).toBe("manual_test.waiting");
  });

  it("signs the body with HMAC-SHA256 of its secret", () => {
    expect(signature("s3cret", "{}")).toBe(`sha256=${createHmac("sha256", "s3cret").update("{}").digest("hex")}`);
  });
});

describe("sending", () => {
  it("posts signed JSON to a local server, through a short-lived child process", async () => {
    const s = await open();
    const hook = newWebhook(s.url);
    const result = await deliver(hook, webhookPayload(event("goalFinished"), "http://localhost:4747", NOW), { sleep: noWait });
    expect(result).toMatchObject({ ok: true, attempts: 1 });
    expect(s.got).toHaveLength(1);
    const r = s.got[0]!;
    expect(r.headers["content-type"]).toBe("application/json");
    expect(r.headers["x-progressor-event"]).toBe("goal.finished");
    expect(r.headers["x-progressor-delivery"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(verify(hook.secret, r)).toBe(true);
    expect(JSON.parse(r.body).goal.title).toBe("Login page");
  });

  it("tries again with longer waits when the server fails, then gives up", async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    const flaky = await open([500, 503]);
    const ok = await deliver(newWebhook(flaky.url), webhookPayload(event("question"), "http://x", NOW), { sleep });
    expect(ok).toMatchObject({ ok: true, attempts: 3 });
    expect(flaky.got).toHaveLength(3);
    // the same delivery each time, so the receiver can drop a repeat
    expect(new Set(flaky.got.map((g) => g.headers["x-progressor-delivery"])).size).toBe(1);
    expect(waits).toHaveLength(2);
    expect(waits[1]!).toBeGreaterThan(waits[0]!);

    const down = await open([500, 500, 500, 500, 500, 500]);
    const failed = await deliver(newWebhook(down.url), webhookPayload(event("question"), "http://x", NOW), { sleep: noWait });
    expect(failed.ok).toBe(false);
    expect(failed.attempts).toBe(4);
    expect(failed.error).toMatch(/500/);
  });

  it("does not try again when the server says the request itself is wrong", async () => {
    const s = await open([404]);
    const r = await deliver(newWebhook(s.url), webhookPayload(event("question"), "http://x", NOW), { sleep: noWait });
    expect(r).toMatchObject({ ok: false, attempts: 1 });
    expect(s.got).toHaveLength(1);
  });

  it("says plainly when the address cannot be reached", async () => {
    const s = await open();
    const url = s.url;
    await s.close();
    stubs.pop();
    const r = await deliver(newWebhook(url), webhookPayload(event("question"), "http://x", NOW), { sleep: noWait });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/reach/i);
  });

  it("sends a test whatever the event switches say", async () => {
    const s = await open();
    const hook: Webhook = { ...newWebhook(s.url), events: { goalFinished: false, taskStarted: false, question: false, checkFailed: false, handTest: false } };
    expect(await sendTestWebhook(hook, "http://localhost:4747", { sleep: noWait })).toMatchObject({ ok: true });
    const body = JSON.parse(s.got[0]!.body);
    expect(body.event).toBe("test");
    expect(body.text).toMatch(/test/i);
    expect(verify(hook.secret, s.got[0]!)).toBe(true);
  });
});

describe("which events go where", () => {
  let settingsFile: string;
  beforeEach(() => {
    settingsFile = join(tempDir("progressor-webhooks-"), "settings.json");
  });

  it("sends nothing while no address is set", async () => {
    const settings = readSettings(settingsFile).webhooks;
    expect(settings.hooks).toEqual([]);
    expect(await sendWebhooks(settingsFile, settings, [event("goalFinished")], "http://x", { sleep: noWait })).toBe(0);
  });

  it("sends each address only the events switched on for it, each event once", async () => {
    const a = await open();
    const b = await open();
    const hookA = newWebhook(a.url);
    const hookB = { ...newWebhook(b.url), events: { ...newWebhook(b.url).events, taskStarted: false } };
    writeSettings(settingsFile, "webhooks", { hooks: [hookA, hookB] });
    const settings = readSettings(settingsFile).webhooks;
    const events = [event("taskStarted"), event("goalFinished")];
    expect(await sendWebhooks(settingsFile, settings, events, "http://x", { sleep: noWait })).toBe(3);
    expect(a.got.map((g) => JSON.parse(g.body).event)).toEqual(["task.started", "goal.finished"]);
    expect(b.got.map((g) => JSON.parse(g.body).event)).toEqual(["goal.finished"]);
    // seen again (a newer hub taking over): not sent twice
    expect(await sendWebhooks(settingsFile, settings, events, "http://x", { sleep: noWait })).toBe(0);
    expect(a.got).toHaveLength(2);
  });

  it("sends nothing while Webhooks are switched off under Features", async () => {
    const s = await open();
    writeSettings(settingsFile, "webhooks", { hooks: [newWebhook(s.url)] });
    writeSettings(settingsFile, "features", { webhooks: false });
    const settings = readSettings(settingsFile).webhooks;
    expect(settings.enabled).toBe(false);
    expect(await sendWebhooks(settingsFile, settings, [event("goalFinished")], "http://x", { sleep: noWait })).toBe(0);
    expect(s.got).toEqual([]);
  });

  it("refuses to save an address that is not http or https", () => {
    expect(() => writeSettings(settingsFile, "webhooks", { hooks: [{ ...newWebhook("https://ok"), url: "file:///x" }] })).toThrow();
  });
});

describe("the new kinds of event", () => {
  const look = (goal: Look[number]["goals"][number]): Look => [{ id: "p", name: "Shop", goals: [goal] }];
  const base = { id: "g", title: "Login page", status: "active" };

  it("a Task started", () => {
    const events = eventsBetween(look({ ...base, started: [] }), look({ ...base, started: [{ id: "t2", title: "Form" }] }));
    expect(events).toEqual([{ kind: "taskStarted", key: "taskStarted/p/g/t2", project: { id: "p", name: "Shop" }, goal: { id: "g", title: "Login page" }, task: { id: "t2", title: "Form" } }]);
  });

  it("checks that failed, once each time they start failing", () => {
    const passing = look({ ...base, checksFailed: false });
    const failing = look({ ...base, checksFailed: true });
    expect(eventsBetween(passing, failing, "2026-12-11T15:30").map((e) => e.key)).toEqual(["checkFailed/p/g/2026-12-11T15:30"]);
    expect(eventsBetween(failing, failing, "2026-12-11T15:31")).toEqual([]);
  });
});

describe("the dashboard", () => {
  let registry: string;
  let project: Project;
  let dash: Dashboard | undefined;
  const settingsFile = () => join(dirname(registry), "settings.json");
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  beforeEach(() => {
    registry = join(tempDir("progressor-registry-"), "projects.json");
    project = new Project({ root: tempDir("progressor-webhook-hub-"), session: { id: "s", pid: process.pid } });
    project.claimGoal(project.addGoal("Ship it", [{ title: "One" }, { title: "Two" }]).id);
  });
  afterEach(async () => {
    await dash?.close();
    dash = undefined;
  });
  const start = async () => {
    dash = await startDashboard({ project, registryFile: registry, port: 20000 + Math.floor(Math.random() * 20000), rescanMs: 50, pollMs: 50 });
    return dash;
  };
  const post = (d: Dashboard, path: string, body: unknown, header = "webhooks") =>
    fetch(new URL(path, d.url), { method: "POST", headers: { origin: new URL(d.url).origin, "x-progressor": header, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("sends a Task started to the address set, signed", async () => {
    const s = await open();
    const hook = newWebhook(s.url);
    writeSettings(settingsFile(), "webhooks", { hooks: [hook] });
    await start();
    await sleep(300);
    project.startTask("t1");
    for (let i = 0; i < 40 && s.got.length === 0; i++) await sleep(150);
    expect(s.got).toHaveLength(1);
    const body = JSON.parse(s.got[0]!.body);
    expect(body.event).toBe("task.started");
    expect(body.task.title).toBe("One");
    expect(verify(hook.secret, s.got[0]!)).toBe(true);
  });

  it("adds, changes, tests and removes an address from Settings, only from its own page", async () => {
    const s = await open();
    const d = await start();
    expect((await post(d, "/api/webhooks/add", { url: s.url }, "ntfy")).status).toBe(403);
    expect((await post(d, "/api/webhooks/add", { url: "ftp://nope" })).status).toBe(400);
    const added = (await (await post(d, "/api/webhooks/add", { url: s.url })).json()) as { hooks: Webhook[] };
    expect(added.hooks).toHaveLength(1);
    const id = added.hooks[0]!.id;
    const secret = readSettings(settingsFile()).webhooks.hooks[0]!.secret;
    // the general settings view never shows the secret
    const general = (await (await fetch(new URL("/api/settings", d.url))).json()) as { settings: { webhooks: { hooks: Webhook[] } } };
    expect(general.settings.webhooks.hooks[0]!.secret).toBe("");
    await post(d, "/api/webhooks/update", { id, events: { question: false } });
    expect(readSettings(settingsFile()).webhooks.hooks[0]!.events.question).toBe(false);
    expect(readSettings(settingsFile()).webhooks.hooks[0]!.events.goalFinished).toBe(true);
    const test = await post(d, "/api/webhooks/test", { id });
    expect(test.status).toBe(200);
    expect(verify(secret, s.got[0]!)).toBe(true);
    const renewed = await post(d, "/api/webhooks/new-secret", { id });
    expect(renewed.status).toBe(200);
    expect(readSettings(settingsFile()).webhooks.hooks[0]!.secret).not.toBe(secret);
    await post(d, "/api/webhooks/remove", { id });
    expect(readSettings(settingsFile()).webhooks.hooks).toEqual([]);
  });
});
