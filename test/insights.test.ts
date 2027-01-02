// Opt-in usage insights (insights.ts): what is sent, that nothing leaves while the switch is off or no
// destination is set, at most once a week, and that it holds no names. Nothing here reaches a
// real outside service: the one real send goes to a stub server on this computer.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildInsights } from "../src/dashboard/routes/insights.js";
import { DEFAULT_OFF, FEATURE_IDS } from "../src/features.js";
import {
  INSIGHTS_DESTINATION,
  SEND_EVERY_MS,
  RETRY_AFTER_MS,
  insightsPayload,
  isDestination,
  maybeSendInsights,
  noteApps,
  osName,
  readInsightsState,
  weeklyCounts,
} from "../src/insights.js";
import { Project } from "../src/project.js";
import { SETTINGS_DEFAULTS, readSettings, writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-11T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const payload = () =>
  insightsPayload({
    version: "1.2.3",
    platform: "linux",
    apps: ["claude-code", "cursor"],
    features: { history: true, risks: false },
    counts: { goals: 2, tasks: 7 },
  });

describe("what would be sent", () => {
  it("is only the agreed fields: version, operating system, AI apps, features on and weekly counts", () => {
    const p = payload();
    expect(Object.keys(p).sort()).toEqual(["apps", "features", "goalsFinished", "os", "schema", "tasksFinished", "version"]);
    expect(p).toMatchObject({ version: "1.2.3", os: "linux", apps: ["claude-code", "cursor"], goalsFinished: 2, tasksFinished: 7 });
    expect(p.features).toContain("history");
    expect(p.features).not.toContain("risks");
  });

  it("names every feature that is on (a missing switch counts as its default), and nothing else", () => {
    const p = insightsPayload({ version: "1.0.0", platform: "win32", apps: [], features: {}, counts: { goals: 0, tasks: 0 } });
    expect(p.features).toEqual(FEATURE_IDS.filter((id) => !DEFAULT_OFF.includes(id)).sort());
    expect(p.os).toBe("windows");
  });

  it("keeps only known app IDs and a plain version, never free text", () => {
    const p = insightsPayload({
      version: "C:/Users/me/secret-project",
      platform: "aix",
      apps: ["claude-code", "My Secret Client" as never, "claude-code"],
      features: {},
      counts: { goals: -3, tasks: 1.5 },
    });
    expect(p.version).toBe("unknown");
    expect(p.os).toBe("other");
    expect(p.apps).toEqual(["claude-code"]);
    expect(p.goalsFinished).toBe(0);
    expect(p.tasksFinished).toBe(1);
  });

  it("maps the operating system to a plain name", () => {
    expect(osName("darwin")).toBe("macos");
    expect(osName("linux")).toBe("linux");
    expect(osName("win32")).toBe("windows");
  });
});

describe("the weekly counts", () => {
  it("count Tasks and Goals finished in the last 7 days only", () => {
    const goals = [
      {
        status: "done" as const,
        tasks: [
          { status: "done" as const, finishedAt: ago(2) },
          { status: "released" as const, finishedAt: ago(1) },
        ],
      },
      { status: "done" as const, tasks: [{ status: "done" as const, finishedAt: ago(20) }] },
      {
        status: "in progress" as const,
        tasks: [
          { status: "done" as const, finishedAt: ago(3) },
          { status: "dropped" as const, finishedAt: ago(1) },
          { status: "in progress" as const },
          { status: "done" as const, updated: { at: ago(6) } },
          { status: "done" as const, finishedAt: "not a date" },
        ],
      },
    ];
    expect(weeklyCounts(goals, NOW)).toEqual({ goals: 1, tasks: 4 });
  });
});

describe("where it goes", () => {
  it("goes to the website by default, and is off until someone turns it on", () => {
    expect(INSIGHTS_DESTINATION).toBe("https://progressor.racstan.dev/api/insights");
    expect(SETTINGS_DEFAULTS.insights).toEqual({ send: false, destination: INSIGHTS_DESTINATION });
  });

  it("takes only an https address, or http on this computer for testing", () => {
    expect(isDestination("")).toBe(true);
    expect(isDestination("https://insights.example.workers.dev/v1")).toBe(true);
    expect(isDestination("http://127.0.0.1:23456/in")).toBe(true);
    expect(isDestination("http://localhost:23456/in")).toBe(true);
    expect(isDestination("http://example.com/in")).toBe(false);
    expect(isDestination("ftp://example.com")).toBe(false);
    expect(isDestination("not a url")).toBe(false);
  });

  it("is a setting that refuses anything else", () => {
    const file = join(tempDir("progressor-insights-settings-"), "settings.json");
    expect(() => writeSettings(file, "insights", { destination: "http://example.com/in" })).toThrow();
    writeSettings(file, "insights", { send: true });
    expect(readSettings(file).insights).toEqual({ send: true, destination: INSIGHTS_DESTINATION });
  });

  it("is off while the feature is switched off under Features", () => {
    const file = join(tempDir("progressor-insights-feature-"), "settings.json");
    writeSettings(file, "insights", { send: true });
    writeSettings(file, "features", { insights: false });
    expect(readSettings(file).insights.send).toBe(false);
  });
});

describe("sending", () => {
  const setup = () => {
    const file = join(tempDir("progressor-insights-state-"), "insights.json");
    const posts: { url: string; body: string }[] = [];
    let answer = true;
    const post = async (url: string, body: string) => {
      posts.push({ url, body });
      if (!answer) throw new Error("unreachable");
      return { ok: true };
    };
    return { file, posts, post, fail: () => (answer = false), heal: () => (answer = true) };
  };

  it("sends nothing while the switch is off", async () => {
    const s = setup();
    let built = 0;
    const r = await maybeSendInsights({ settings: { send: false, destination: "https://x.example/in" }, file: s.file, build: () => (built++, payload()), post: s.post, now: NOW.getTime() });
    expect(r).toBe("off");
    expect(s.posts).toHaveLength(0);
    expect(built).toBe(0);
  });

  it("sends nothing while the destination is empty, even with the switch on", async () => {
    const s = setup();
    const r = await maybeSendInsights({ settings: { send: true, destination: "" }, file: s.file, build: payload, post: s.post, now: NOW.getTime() });
    expect(r).toBe("no destination");
    expect(s.posts).toHaveLength(0);
  });

  it("sends at most once a week", async () => {
    const s = setup();
    const settings = { send: true, destination: "https://x.example/in" };
    const t = NOW.getTime();
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t })).toBe("sent");
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t + SEND_EVERY_MS - 1 })).toBe("not due");
    expect(s.posts).toHaveLength(1);
    expect(JSON.parse(s.posts[0]!.body)).toEqual(payload());
    expect(readInsightsState(s.file).sentAt).toBe(t);
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t + SEND_EVERY_MS })).toBe("sent");
    expect(s.posts).toHaveLength(2);
  });

  it("after a failure waits a day before trying again", async () => {
    const s = setup();
    const settings = { send: true, destination: "https://x.example/in" };
    const t = NOW.getTime();
    s.fail();
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t })).toBe("failed");
    s.heal();
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t + RETRY_AFTER_MS - 1 })).toBe("not due");
    expect(await maybeSendInsights({ settings, file: s.file, build: payload, post: s.post, now: t + RETRY_AFTER_MS })).toBe("sent");
  });

  it("remembers the AI apps seen until they are sent, then starts again", async () => {
    const s = setup();
    noteApps(s.file, ["cursor"]);
    noteApps(s.file, ["claude-code", "cursor"]);
    expect(readInsightsState(s.file).apps).toEqual(["claude-code", "cursor"]);
    await maybeSendInsights({ settings: { send: true, destination: "https://x.example/in" }, file: s.file, build: payload, post: s.post, now: NOW.getTime() });
    expect(readInsightsState(s.file).apps).toEqual([]);
  });

  it("really posts the counts to a server on this computer", async () => {
    const got: string[] = [];
    const stub = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d)).on("end", () => {
        got.push(`${req.method} ${req.headers["content-type"]} ${body}`);
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((r) => stub.listen(20000 + Math.floor(Math.random() * 20000), "127.0.0.1", r));
    try {
      const { port } = stub.address() as AddressInfo;
      const file = join(tempDir("progressor-insights-stub-"), "insights.json");
      const r = await maybeSendInsights({ settings: { send: true, destination: `http://127.0.0.1:${port}/in` }, file, build: payload, now: NOW.getTime() });
      expect(r).toBe("sent");
      expect(got).toHaveLength(1);
      expect(got[0]).toBe(`POST application/json ${JSON.stringify(payload())}`);
    } finally {
      stub.close();
    }
  });
});

describe("the counts of this computer", () => {
  it("hold no project name or folder", () => {
    const dir = tempDir("progressor-insights-build-");
    const project = new Project({ root: join(dir, "very-private-project"), session: { id: "s", pid: process.pid } });
    project.addGoal("Secret goal title", [{ title: "Secret task title" }]);
    const counts = buildInsights({ settingsFile: join(dir, "settings.json"), insightsFile: join(dir, "insights.json"), projects: [project], records: [] });
    expect(Object.keys(counts).sort()).toEqual(["apps", "features", "goalsFinished", "os", "schema", "tasksFinished", "version"]);
    const text = JSON.stringify(counts);
    for (const secret of ["very-private-project", "Secret", dir.replace(/\\/g, "\\\\")]) expect(text).not.toContain(secret);
  });
});
