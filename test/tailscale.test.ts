// The dashboard over Tailscale (tailscale.ts): this computer's own Tailscale name and addresses, read
// from `tailscale status --json` now and then, and whether `tailscale serve` passes HTTPS on to it.
import { describe, expect, it } from "vitest";
import { networkHostAllowed } from "../src/dashboard/network.js";
import { TailscaleWatch, isTailscaleAddress, readServe, readStatus } from "../src/dashboard/tailscale.js";

const STATUS = JSON.stringify({
  BackendState: "Running",
  Self: { DNSName: "my-pc.tail1234.ts.net.", HostName: "my-pc", TailscaleIPs: ["100.101.102.103", "fd7a:115c:a1e0::1"] },
  Peer: { x: { DNSName: "phone.tail1234.ts.net.", TailscaleIPs: ["100.90.1.2"] } },
});
const SERVE = (port: number, funnel = false) =>
  JSON.stringify({
    TCP: { "443": { HTTPS: true } },
    Web: { "my-pc.tail1234.ts.net:443": { Handlers: { "/": { Proxy: `http://127.0.0.1:${port}` } } } },
    ...(funnel ? { AllowFunnel: { "my-pc.tail1234.ts.net:443": true } } : {}),
  });

describe("this computer on Tailscale", () => {
  it("is its own name, without the trailing dot, and its IPv4 address", () => {
    expect(readStatus(STATUS)).toEqual({ name: "my-pc.tail1234.ts.net", ips: ["100.101.102.103"] });
  });

  it("is nothing when Tailscale is stopped, logged out, or answers something else", () => {
    expect(readStatus(JSON.stringify({ BackendState: "Stopped", Self: { DNSName: "my-pc.tail1234.ts.net." } }))).toEqual({ ips: [] });
    expect(readStatus(JSON.stringify({ BackendState: "NeedsLogin", Self: { DNSName: "" } }))).toEqual({ ips: [] });
    expect(readStatus("not json")).toEqual({ ips: [] });
    expect(readStatus("")).toEqual({ ips: [] });
  });

  it("never takes a name that is not a plain .ts.net name", () => {
    const odd = (DNSName: string) => readStatus(JSON.stringify({ BackendState: "Running", Self: { DNSName, TailscaleIPs: [] } })).name;
    expect(odd("evil.example.")).toBeUndefined();
    expect(odd("a b.ts.net.")).toBeUndefined();
    expect(odd("ts.net.")).toBeUndefined();
    expect(odd("My-PC.Tail1234.TS.NET.")).toBe("my-pc.tail1234.ts.net");
  });

  it("knows Tailscale's addresses (100.64.0.0 to 100.127.255.255)", () => {
    expect(isTailscaleAddress("100.64.0.1")).toBe(true);
    expect(isTailscaleAddress("100.127.255.254")).toBe(true);
    expect(isTailscaleAddress("100.128.0.1")).toBe(false);
    expect(isTailscaleAddress("100.63.0.1")).toBe(false);
    expect(isTailscaleAddress("192.168.1.20")).toBe(false);
  });
});

describe("tailscale serve", () => {
  it("is set up when it passes this name's HTTPS on to the dashboard's port on this computer", () => {
    expect(readServe(SERVE(4747), "my-pc.tail1234.ts.net", 4747)).toEqual({ https: "https://my-pc.tail1234.ts.net/", funnel: false });
    const other = JSON.stringify({ Web: { "my-pc.tail1234.ts.net:8443": { Handlers: { "/": { Proxy: "http://localhost:4747/" } } } } });
    expect(readServe(other, "my-pc.tail1234.ts.net", 4747)).toEqual({ https: "https://my-pc.tail1234.ts.net:8443/", funnel: false });
  });

  it("is not set up for another port, another name, or another computer", () => {
    expect(readServe(SERVE(3000), "my-pc.tail1234.ts.net", 4747)).toEqual({});
    expect(readServe(SERVE(4747), "other.tail1234.ts.net", 4747)).toEqual({});
    const remote = JSON.stringify({ Web: { "my-pc.tail1234.ts.net:443": { Handlers: { "/": { Proxy: "http://10.0.0.5:4747" } } } } });
    expect(readServe(remote, "my-pc.tail1234.ts.net", 4747)).toEqual({});
    expect(readServe("{}", "my-pc.tail1234.ts.net", 4747)).toEqual({});
    expect(readServe("oops", "my-pc.tail1234.ts.net", 4747)).toEqual({});
  });

  it("says when Funnel puts it on the public internet", () => {
    expect(readServe(SERVE(4747, true), "my-pc.tail1234.ts.net", 4747)).toEqual({ https: "https://my-pc.tail1234.ts.net/", funnel: true });
  });
});

describe("looking Tailscale up", () => {
  const fake = (answers: Record<string, string | undefined>) => {
    const calls: string[] = [];
    const run = async (args: string[]) => {
      calls.push(args.join(" "));
      return answers[args.join(" ")];
    };
    return { calls, run };
  };

  it("knows nothing until it has looked, and never blocks", () => {
    const watch = new TailscaleWatch(fake({}).run);
    expect(watch.current()).toEqual({ ips: [] });
  });

  it("reads the name, the addresses and serve once, and keeps them", async () => {
    const f = fake({ "status --json": STATUS, "serve status --json": SERVE(4747) });
    const watch = new TailscaleWatch(f.run);
    await watch.refresh(4747, 1000);
    expect(watch.current()).toEqual({ name: "my-pc.tail1234.ts.net", ips: ["100.101.102.103"], https: "https://my-pc.tail1234.ts.net/", funnel: false });
    await watch.refresh(4747, 2000);
    await watch.refresh(4747, 60_000);
    expect(f.calls).toEqual(["status --json", "serve status --json"]);
  });

  it("looks again only after ten minutes, or after half a minute when asked to look soon", async () => {
    const f = fake({ "status --json": STATUS });
    const watch = new TailscaleWatch(f.run);
    await watch.refresh(4747, 0);
    await watch.soon(4747, 20_000);
    expect(f.calls.filter((c) => c === "status --json")).toHaveLength(1);
    await watch.soon(4747, 31_000);
    expect(f.calls.filter((c) => c === "status --json")).toHaveLength(2);
    await watch.refresh(4747, 31_000 + 9 * 60_000);
    expect(f.calls.filter((c) => c === "status --json")).toHaveLength(2);
    await watch.refresh(4747, 31_000 + 11 * 60_000);
    expect(f.calls.filter((c) => c === "status --json")).toHaveLength(3);
  });

  it("asks again at once when the dashboard moved to another port", async () => {
    const f = fake({ "status --json": STATUS, "serve status --json": SERVE(4800) });
    const watch = new TailscaleWatch(f.run);
    await watch.refresh(4747, 0);
    expect(watch.current().https).toBeUndefined();
    await watch.refresh(4800, 1000);
    expect(watch.current().https).toBe("https://my-pc.tail1234.ts.net/");
  });

  it("is nothing when there is no tailscale program or it is not running", async () => {
    const watch = new TailscaleWatch(fake({}).run);
    await watch.refresh(4747, 0);
    expect(watch.current()).toEqual({ ips: [] });
  });

  it("forgets the name when Tailscale is turned off", async () => {
    const answers: Record<string, string | undefined> = { "status --json": STATUS };
    const watch = new TailscaleWatch(fake(answers).run);
    await watch.refresh(4747, 0);
    answers["status --json"] = undefined;
    await watch.refresh(4747, 11 * 60_000);
    expect(watch.current()).toEqual({ ips: [] });
  });
});

describe("the names a device on the network may use", () => {
  it("include this computer's own Tailscale name, but no other .ts.net name", () => {
    const own = "my-pc.tail1234.ts.net";
    expect(networkHostAllowed("my-pc.tail1234.ts.net:4747", "my-pc", own)).toBe(true);
    expect(networkHostAllowed("MY-PC.tail1234.ts.net", "my-pc", own)).toBe(true);
    expect(networkHostAllowed("other.tail1234.ts.net:4747", "my-pc", own)).toBe(false);
    expect(networkHostAllowed("my-pc.tail9999.ts.net:4747", "my-pc", own)).toBe(false);
    expect(networkHostAllowed("my-pc.tail1234.ts.net.evil.example", "my-pc", own)).toBe(false);
    expect(networkHostAllowed("my-pc.tail1234.ts.net:4747", "my-pc")).toBe(false);
    expect(networkHostAllowed("my-pc.tail1234.ts.net:4747", "my-pc", undefined)).toBe(false);
  });
});

describe("the label on each address in Settings", () => {
  it("says Tailscale for this computer's Tailscale addresses, and home network for the rest", async () => {
    const { addressKind } = await import("../src/dashboard/routes/network.js");
    expect(addressKind("http://100.101.102.103:4747/", [])).toBe("tailscale");
    expect(addressKind("http://192.168.1.20:4747/", [])).toBe("home");
    expect(addressKind("http://10.0.0.9:4747/", ["10.0.0.9"])).toBe("tailscale");
  });
});
