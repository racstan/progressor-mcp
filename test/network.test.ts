// The dashboard on the Developer's network (network.ts): which addresses it is opened on, the
// sign-in code and the device cookie, and how many wrong codes an address may try.
import { describe, expect, it } from "vitest";
import {
  DEVICE_COOKIE,
  PairGuard,
  deviceCookie,
  isPaired,
  lanAddresses,
  networkHostAllowed,
  pairCode,
  qrSvg,
  sameCode,
  signInPage,
} from "../src/dashboard/network.js";
import type { IncomingMessage } from "node:http";

const iface = (address: string, family: "IPv4" | "IPv6" = "IPv4", internal = false) =>
  ({ address, family, internal, netmask: "255.255.255.0", mac: "00:00:00:00:00:00", cidr: null }) as never;

const withCookie = (cookie: string | undefined) => ({ headers: cookie === undefined ? {} : { cookie } }) as IncomingMessage;

describe("the addresses the dashboard is opened on from other devices", () => {
  it("are this computer's own IPv4 network addresses, not loopback or self-assigned ones", () => {
    const found = lanAddresses({
      lo: [iface("127.0.0.1", "IPv4", true), iface("::1", "IPv6", true)],
      wifi: [iface("192.168.1.20"), iface("fe80::1", "IPv6")],
      eth: [iface("10.0.0.7"), iface("169.254.3.4")],
    });
    expect(found).toEqual(["192.168.1.20", "10.0.0.7"]);
  });

  it("put the Wi-Fi's and cable's first, before virtual machines, containers and the Windows hotspot", () => {
    const found = lanAddresses({
      "Local Area Connection* 12": [iface("192.168.137.1")],
      "vEthernet (WSL)": [iface("172.20.48.1")],
      docker0: [iface("172.17.0.1")],
      "Wi-Fi 2": [iface("192.168.0.103")],
      eth0: [iface("10.1.2.3")],
    });
    expect(found).toEqual(["192.168.0.103", "10.1.2.3", "192.168.137.1", "172.20.48.1", "172.17.0.1"]);
  });

  it("are none when the computer is on no network", () => {
    expect(lanAddresses({ lo: [iface("127.0.0.1", "IPv4", true)] })).toEqual([]);
  });
});

describe("the sign-in code", () => {
  it("is 8 easy-to-read characters in two groups, the same for the same key", () => {
    const code = pairCode("a".repeat(48));
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(pairCode("a".repeat(48))).toBe(code);
    expect(pairCode("b".repeat(48))).not.toBe(code);
  });

  it("is accepted however it is typed: lower case, spaces, without the dash", () => {
    const key = "c".repeat(48);
    const code = pairCode(key);
    expect(sameCode(key, code)).toBe(true);
    expect(sameCode(key, ` ${code.toLowerCase().replace("-", " ")} `)).toBe(true);
    expect(sameCode(key, code.replace("-", ""))).toBe(true);
    expect(sameCode(key, "AAAA-AAAA")).toBe(false);
    expect(sameCode(key, "")).toBe(false);
    expect(sameCode("", "")).toBe(false);
  });
});

describe("the device cookie", () => {
  const key = "d".repeat(48);
  it("signs a device in while the key is the same", () => {
    expect(isPaired(withCookie(`${DEVICE_COOKIE}=${deviceCookie(key)}`), key)).toBe(true);
    expect(isPaired(withCookie(`theme=dark; ${DEVICE_COOKIE}=${deviceCookie(key)}; other=1`), key)).toBe(true);
  });

  it("no longer does once the key is new, or with no cookie or a wrong one", () => {
    expect(isPaired(withCookie(`${DEVICE_COOKIE}=${deviceCookie(key)}`), "e".repeat(48))).toBe(false);
    expect(isPaired(withCookie(undefined), key)).toBe(false);
    expect(isPaired(withCookie(`${DEVICE_COOKIE}=nope`), key)).toBe(false);
    expect(isPaired(withCookie(`${DEVICE_COOKIE}=${deviceCookie(key)}`), "")).toBe(false);
  });
});

describe("wrong codes", () => {
  it("lock out an address for a while after five, without locking out the others", () => {
    const guard = new PairGuard();
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(guard.allowed("192.168.1.9", t)).toBe(true);
      guard.failed("192.168.1.9", t);
    }
    expect(guard.allowed("192.168.1.9", t + 1000)).toBe(false);
    expect(guard.allowed("192.168.1.10", t + 1000)).toBe(true);
    expect(guard.allowed("192.168.1.9", t + 16 * 60_000)).toBe(true);
  });

  it("are forgotten after a right one", () => {
    const guard = new PairGuard();
    for (let i = 0; i < 4; i++) guard.failed("a", 0);
    guard.succeeded("a");
    guard.failed("a", 0);
    expect(guard.allowed("a", 0)).toBe(true);
  });
});

describe("the host a device asks for", () => {
  it("is an IP address or this computer's name, never another site's name", () => {
    expect(networkHostAllowed("192.168.1.20:4747", "my-pc")).toBe(true);
    expect(networkHostAllowed("[fe80::1]:4747", "my-pc")).toBe(true);
    expect(networkHostAllowed("My-PC:4747", "my-pc")).toBe(true);
    expect(networkHostAllowed("my-pc.local:4747", "my-pc")).toBe(true);
    expect(networkHostAllowed("my-pc.lan", "my-pc")).toBe(true);
    expect(networkHostAllowed("attacker.example:4747", "my-pc")).toBe(false);
    expect(networkHostAllowed("my-pc.attacker.example", "my-pc")).toBe(false);
    expect(networkHostAllowed(undefined, "my-pc")).toBe(false);
  });
});

describe("the sign-in page", () => {
  it("asks for the code, says what went wrong, and escapes what it shows", () => {
    const page = signInPage({ error: "Wrong <code>" });
    expect(page).toContain('name="code"');
    expect(page).toContain('method="post"');
    expect(page).toContain("Wrong &lt;code&gt;");
    expect(page).not.toContain("<code>");
  });
});

describe("the QR code", () => {
  it("is a picture (SVG)", () => {
    const svg = qrSvg("http://192.168.1.20:4747/pair?key=abc");
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>$/);
  });
});

describe("the setting", () => {
  it("is off by default, gets a key when first turned on, and never shows the key", async () => {
    const { join } = await import("node:path");
    const { tempDir } = await import("./tmp.js");
    const { maskSecrets, readSettings, renewNetworkKey, writeSettings } = await import("../src/settings.js");
    const file = join(tempDir("progressor-network-settings-"), "settings.json");
    expect(readSettings(file).network).toEqual({ enabled: false, key: "" });
    const on = writeSettings(file, "network", { enabled: true }).network;
    expect(on.key).toMatch(/^[0-9a-f]{48}$/);
    const shown = maskSecrets(readSettings(file));
    expect(shown.settings.network.key).toBe("");
    expect(shown.secretsSet).toContain("network.key");
    expect(renewNetworkKey(file).network.key).not.toBe(on.key);
    expect(() => writeSettings(file, "network", { key: "guessable" })).toThrow();
  });
});

describe("a page on a device that was signed out", () => {
  it("is loaded again (to show the sign-in page) when the dashboard says to sign in, and only then", async () => {
    const { signedOutFetch } = await import("../src/ui/writeToken.js");
    let reloads = 0;
    const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });
    const origin = "http://192.168.1.20:4747";
    await signedOutFetch(answer(401, { signIn: true }), origin, () => reloads++)(`${origin}/api/projects`);
    expect(reloads).toBe(1);
    await signedOutFetch(answer(401, { error: "other" }), origin, () => reloads++)(`${origin}/api/projects`);
    await signedOutFetch(answer(200, { signIn: true }), origin, () => reloads++)("/api/projects");
    await signedOutFetch(answer(401, { signIn: true }), origin, () => reloads++)("https://ntfy.sh/x");
    expect(reloads).toBe(1);
  });
});
