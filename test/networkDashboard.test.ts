// The dashboard on the Developer's network, end to end: off until turned on in Settings, then also
// answering on the computer's network addresses, where every request needs a signed-in device.
// 127.0.0.2 stands in for the network address, so the test needs no real network.
import { request } from "node:http";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { DEVICE_COOKIE, deviceCookie, pairCode } from "../src/dashboard/network.js";
import { dashboardToken } from "../src/dashboard/respond.js";
import { Project } from "../src/project.js";
import { readSettings, writeSettings } from "../src/settings.js";
import { tempDir } from "./tmp.js";

const LAN = "127.0.0.2";
/**
 * Whether this computer answers on LAN at all: Linux and Windows answer on every 127.x address, but
 * macOS only on 127.0.0.1 unless another is added by hand, so there these tests have nothing to talk to.
 */
const lanWorks = await new Promise<boolean>((done) => {
  const s = createServer();
  s.once("error", () => done(false));
  s.listen(0, LAN, () => s.close(() => done(true)));
});
let d: Dashboard;
let settingsFile: string;
let port: number;

interface Raw {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}
/** A request made with Node's own client, so the Host and every header are exactly as given. */
function raw(address: string, path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Raw> {
  return new Promise((done, fail) => {
    const req = request(
      { host: address, port, path, method: options.method ?? "GET", headers: { host: `${address}:${port}`, ...options.headers }, timeout: 3000 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    req.on("error", fail);
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.end(options.body);
  });
}

const answers = async (address: string) => {
  try {
    await raw(address, "/api/info");
    return true;
  } catch {
    return false;
  }
};

/** Waits until something is so, for up to two seconds. */
async function until(check: () => Promise<boolean>): Promise<boolean> {
  const end = Date.now() + 2000;
  do {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  } while (Date.now() < end);
  return false;
}

const key = () => readSettings(settingsFile).network.key;
const signedIn = () => `${DEVICE_COOKIE}=${deviceCookie(key())}`;
const fromLocalPage = (kind: string) => ({ origin: `http://localhost:${port}`, "x-progressor": kind, "x-progressor-token": dashboardToken, "content-type": "application/json" });
const turn = (on: boolean) =>
  raw("127.0.0.1", "/api/settings", { method: "POST", headers: { ...fromLocalPage("settings"), host: `localhost:${port}` }, body: JSON.stringify({ section: "network", values: { enabled: on } }) });

beforeEach(async () => {
  const dir = tempDir("progressor-network-");
  settingsFile = join(dir, "settings.json");
  const ui = tempDir("progressor-ui-");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(join(ui, "index.html"), "<!doctype html><html><head><title>Progressor</title></head><body></body></html>");
  const project = new Project({ root: tempDir("progressor-network-project-"), session: { id: "s-a", pid: process.pid } });
  project.addGoal("Dark mode", [{ title: "Add the switch" }]);
  port = 20000 + Math.floor(Math.random() * 20000);
  d = await startDashboard({ project, registryFile: join(dir, "projects.json"), settingsFile, port, uiDir: ui, networkAddresses: () => [LAN] });
  port = d.port;
});
afterEach(async () => {
  await d.close();
});

describe.skipIf(!lanWorks)("the dashboard on your network", () => {
  it("is off until it is turned on, then answers on the network address too, and stops when turned off", async () => {
    expect(await answers(LAN)).toBe(false);
    expect((await turn(true)).status).toBe(200);
    expect(await until(() => answers(LAN))).toBe(true);
    expect(key()).toMatch(/^[0-9a-f]{48}$/);
    expect((await turn(false)).status).toBe(200);
    expect(await until(async () => !(await answers(LAN)))).toBe(true);
  });

  it("starts on the network by itself when it was left on", async () => {
    await d.close();
    writeSettings(settingsFile, "network", { enabled: true });
    const project = new Project({ root: tempDir("progressor-network-project-"), session: { id: "s-b", pid: process.pid } });
    d = await startDashboard({ project, registryFile: join(tempDir("progressor-network-"), "projects.json"), settingsFile, port, networkAddresses: () => [LAN] });
    port = d.port;
    expect(await until(() => answers(LAN))).toBe(true);
  });

  describe("once on", () => {
    beforeEach(async () => {
      await turn(true);
      await until(() => answers(LAN));
    });

    it("shows a device that is not signed in only the sign-in page, never the plan", async () => {
      const page = await raw(LAN, "/");
      expect(page.status).toBe(401);
      expect(page.body).toContain('name="code"');
      expect(page.body).not.toContain(dashboardToken);
      expect((await raw(LAN, "/api/projects")).status).toBe(401);
      expect((await raw(LAN, "/api/events")).status).toBe(401);
      expect((await raw(LAN, "/api/info")).status).toBe(401);
    });

    it("does not let a device skip signing in by naming localhost as the host", async () => {
      expect((await raw(LAN, "/api/projects", { headers: { host: `localhost:${port}` } })).status).toBe(403);
      expect((await raw(LAN, "/api/projects", { headers: { host: `127.0.0.1:${port}` } })).status).toBe(401);
    });

    it("refuses another site's name as the host", async () => {
      expect((await raw(LAN, "/", { headers: { host: `attacker.example:${port}`, cookie: signedIn() } })).status).toBe(403);
    });

    it("signs a device in from the QR code's link, for a year", async () => {
      const res = await raw(LAN, `/pair?key=${key()}`);
      expect(res.status).toBe(303);
      expect(res.headers.location).toBe("/");
      const cookie = String(res.headers["set-cookie"]);
      expect(cookie).toContain(`${DEVICE_COOKIE}=${deviceCookie(key())}`);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Max-Age=31536000/);
      const projects = await raw(LAN, "/api/projects", { headers: { cookie: signedIn() } });
      expect(projects.status).toBe(200);
      const page = await raw(LAN, "/", { headers: { cookie: signedIn() } });
      expect(page.status).toBe(200);
      expect(page.body).toContain(dashboardToken);
    });

    it("does not sign in with a wrong link", async () => {
      const res = await raw(LAN, "/pair?key=wrong");
      expect(res.status).toBe(401);
      expect(res.headers["set-cookie"]).toBeUndefined();
    });

    it("signs a device in with the typed code, and locks out an address after five wrong ones", async () => {
      const send = (code: string) =>
        raw(LAN, "/pair", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: `http://${LAN}:${port}` }, body: `code=${encodeURIComponent(code)}` });
      const right = await send(pairCode(key()).toLowerCase());
      expect(right.status).toBe(303);
      expect(String(right.headers["set-cookie"])).toContain(deviceCookie(key()));
      for (let i = 0; i < 5; i++) expect((await send("AAAA-AAAA")).status).toBe(401);
      const locked = await send(pairCode(key()));
      expect(locked.status).toBe(429);
      expect(locked.headers["set-cookie"]).toBeUndefined();
    });

    it("lets a signed-in device change things from its own page, and only from it", async () => {
      const own = { origin: `http://${LAN}:${port}`, "x-progressor": "settings", "x-progressor-token": dashboardToken, "content-type": "application/json", cookie: signedIn() };
      const body = JSON.stringify({ section: "ci", values: { enabled: false } });
      expect((await raw(LAN, "/api/settings", { method: "POST", headers: own, body })).status).toBe(200);
      // a page on localhost cannot send a change through the network address, nor one without the cookie
      expect((await raw(LAN, "/api/settings", { method: "POST", headers: { ...own, origin: `http://localhost:${port}` }, body })).status).toBe(403);
      const { cookie: _, ...noCookie } = own;
      expect((await raw(LAN, "/api/settings", { method: "POST", headers: noCookie, body })).status).toBe(401);
    });

    it("leaves the network setting itself to this computer", async () => {
      const own = { origin: `http://${LAN}:${port}`, "x-progressor": "settings", "x-progressor-token": dashboardToken, "content-type": "application/json", cookie: signedIn() };
      const before = key();
      const change = (values: unknown) => raw(LAN, "/api/settings", { method: "POST", headers: own, body: JSON.stringify({ section: "network", values }) });
      expect((await change({ key: "f".repeat(48) })).status).toBe(403);
      expect((await change({ enabled: false })).status).toBe(403);
      expect((await raw(LAN, "/api/settings/reset", { method: "POST", headers: own, body: JSON.stringify({ section: "network" }) })).status).toBe(403);
      expect((await raw(LAN, "/api/settings/reset", { method: "POST", headers: own, body: JSON.stringify({}) })).status).toBe(403);
      expect(key()).toBe(before);
      expect(readSettings(settingsFile).network.enabled).toBe(true);
    });

    it("never lets a device on the network take the dashboard over", async () => {
      const res = await raw(LAN, "/api/hub/step-down", { method: "POST", headers: { "x-progressor": "step-down", "x-progressor-hub": "999", cookie: signedIn() } });
      expect(res.status).toBe(403);
      expect(d.role).toBe("serving");
    });

    it("shows the sign-in link and code on this computer only", async () => {
      const here = JSON.parse((await raw("127.0.0.1", "/api/network", { headers: { host: `localhost:${port}` } })).body);
      expect(here.enabled).toBe(true);
      expect(here.addresses).toEqual([`http://${LAN}:${port}/`]);
      expect(here.code).toBe(pairCode(key()));
      expect(here.link).toBe(`http://${LAN}:${port}/pair?key=${key()}`);
      expect(here.qr).toMatch(/^<svg/);
      const there = JSON.parse((await raw(LAN, "/api/network", { headers: { cookie: signedIn() } })).body);
      expect(there.addresses).toEqual([`http://${LAN}:${port}/`]);
      expect(there.code).toBeUndefined();
      expect(there.link).toBeUndefined();
      expect(there.qr).toBeUndefined();
    });

    it("signs every device out when a new code is made, from this computer only", async () => {
      const old = signedIn();
      expect((await raw(LAN, "/api/network/new-key", { method: "POST", headers: { origin: `http://${LAN}:${port}`, "x-progressor": "network", "x-progressor-token": dashboardToken, cookie: old } })).status).toBe(403);
      const res = await raw("127.0.0.1", "/api/network/new-key", { method: "POST", headers: { ...fromLocalPage("network"), host: `localhost:${port}` } });
      expect(res.status).toBe(200);
      expect((await raw(LAN, "/api/projects", { headers: { cookie: old } })).status).toBe(401);
      expect((await raw(LAN, "/api/projects", { headers: { cookie: signedIn() } })).status).toBe(200);
    });

    it("sends live updates to a signed-in device", async () => {
      const seen = await new Promise<string>((done, fail) => {
        const req = request({ host: LAN, port, path: "/api/events", headers: { host: `${LAN}:${port}`, cookie: signedIn() } }, (res) => {
          expect(res.statusCode).toBe(200);
          let text = "";
          let asked = false;
          res.on("error", () => undefined);
          res.on("data", (c: Buffer) => {
            text += c.toString();
            if (text.includes(": connected") && !asked) {
              asked = true;
              void turnCi().catch(() => undefined);
            }
            if (text.includes("event: settings")) {
              req.destroy();
              done(text);
            }
          });
        });
        req.on("error", (e) => (e.message.includes("socket hang up") ? undefined : fail(e)));
        req.end();
        const turnCi = () =>
          raw("127.0.0.1", "/api/settings", { method: "POST", headers: { ...fromLocalPage("settings"), host: `localhost:${port}` }, body: JSON.stringify({ section: "ci", values: { enabled: false } }) });
      });
      expect(seen).toContain("event: settings");
    });

    it("leaves this computer's own page as it was: no sign-in", async () => {
      expect((await raw("127.0.0.1", "/api/projects", { headers: { host: `localhost:${port}` } })).status).toBe(200);
    });
  });
});
