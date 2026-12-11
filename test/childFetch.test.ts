import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchInChild } from "../src/childFetch.js";

let server: Server;
let base: string;
let active = 0;
let most = 0;
const seen: { method?: string; auth?: string; body: string }[] = [];

const bodyOf = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let s = "";
    req.on("data", (d) => (s += d)).on("end", () => resolve(s));
  });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    active++;
    most = Math.max(most, active);
    const body = await bodyOf(req);
    seen.push({ method: req.method, auth: req.headers.authorization, body });
    await new Promise((r) => setTimeout(r, req.url === "/slow" ? 150 : 0));
    active--;
    if (req.url === "/moved") {
      res.writeHead(302, { location: "/json" });
      return res.end();
    }
    res.writeHead(req.url === "/missing" ? 404 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify({ path: req.url }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("fetching in a short child process (memory rule s11)", () => {
  it("hands back the status and the body", async () => {
    expect(await fetchInChild(`${base}/json`)).toEqual({ status: 200, ok: true, body: '{"path":"/json"}' });
    expect(await fetchInChild(`${base}/missing`)).toMatchObject({ status: 404, ok: false });
  });

  it("sends the method, headers and body, without putting them on the command line", async () => {
    seen.length = 0;
    await fetchInChild(`${base}/post`, { method: "POST", headers: { Authorization: "Bearer secret" }, body: "hello" });
    expect(seen).toEqual([{ method: "POST", auth: "Bearer secret", body: "hello" }]);
  });

  it("refuses a redirect when asked to", async () => {
    await expect(fetchInChild(`${base}/moved`, { redirect: "error" })).rejects.toThrow();
  });

  it("runs one child at a time, so many requests at once never start many processes", async () => {
    most = 0;
    await Promise.all([1, 2, 3].map(() => fetchInChild(`${base}/slow`)));
    expect(most).toBe(1);
  });

  it("fails when nothing answers", async () => {
    await expect(fetchInChild("http://127.0.0.1:9/none", { timeoutMs: 2000 })).rejects.toThrow();
  });
});
