// The dashboard on the Developer's network (Settings > Phone and network): when it is turned on, the hub
// also listens on this computer's network addresses, so a phone, tablet or other computer on the same
// network can open it. Every request that comes in on a network address needs a signed-in device:
// a cookie that only the sign-in link (in the QR code) or the typed code gives. Requests on localhost
// are not touched by any of this.
//
// The key behind the link, the code and the cookie is kept with the settings (network.key, a secret).
// A new key signs every device out.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { hostname, networkInterfaces } from "node:os";
import qrcode from "qrcode-generator";

/** The cookie a signed-in device sends. */
export const DEVICE_COOKIE = "progressor_device";
/** How long a device stays signed in: a year. */
export const DEVICE_COOKIE_SECONDS = 365 * 24 * 60 * 60;

type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * Adapters that are not the computer's own Wi-Fi or cable: virtual machines, containers, VPNs and the
 * hotspot Windows shares its connection on ("Local Area Connection* 12", 192.168.137.1).
 */
const OTHER_ADAPTER = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|local area connection\*|^br-|^veth|virbr|tailscale|zerotier|utun|^tun|^tap/i;

/**
 * This computer's IPv4 addresses on its networks: not loopback, not self-assigned (169.254.x.x). The
 * Wi-Fi's and cable's come first, as the first is the one in the QR code.
 */
export function lanAddresses(ifaces: Interfaces = networkInterfaces()): string[] {
  const found: { address: string; other: boolean }[] = [];
  for (const [name, list] of Object.entries(ifaces))
    for (const a of list ?? [])
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.") && !found.some((f) => f.address === a.address))
        found.push({ address: a.address, other: OTHER_ADAPTER.test(name) || a.address.startsWith("192.168.137.") });
  return [...found.filter((f) => !f.other), ...found.filter((f) => f.other)].map((f) => f.address);
}

const mac = (key: string, what: string) => createHmac("sha256", key).update(what).digest();

/** Letters and digits that cannot be mixed up when read off a screen (no I, O, 0, 1). */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** The code a device types to sign in: 8 characters, as two groups of four. */
export function pairCode(key: string): string {
  const bytes = mac(key, "progressor pairing code");
  const chars = Array.from(bytes.subarray(0, 8), (b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

const tidy = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Whether a typed code is the code for this key, however it was typed. */
export function sameCode(key: string, typed: string): boolean {
  return !!key && same(tidy(typed), tidy(pairCode(key)));
}

/** Whether the link's key is this key. */
export function sameKey(key: string, given: string): boolean {
  return !!key && same(given, key);
}

/** The cookie's value for a signed-in device: the same for every device until the key is new. */
export function deviceCookie(key: string): string {
  return mac(key, "progressor signed-in device").toString("hex");
}

/** The Set-Cookie header that signs a device in; over HTTPS (tailscale serve) it is sent back over HTTPS only. */
export function deviceCookieHeader(key: string, secure = false): string {
  return `${DEVICE_COOKIE}=${deviceCookie(key)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DEVICE_COOKIE_SECONDS}${secure ? "; Secure" : ""}`;
}

/** Whether a request comes from a signed-in device. */
export function isPaired(req: IncomingMessage, key: string): boolean {
  if (!key) return false;
  const header = String(req.headers.cookie ?? "");
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === DEVICE_COOKIE && same(rest.join("="), deviceCookie(key))) return true;
  }
  return false;
}

/** How many wrong codes an address may type before it has to wait, and how long. */
const MAX_WRONG = 5;
const LOCKED_MS = 15 * 60_000;

/** Counts wrong codes by address, so the code cannot be guessed by trying them all. */
export class PairGuard {
  private readonly wrong = new Map<string, { count: number; at: number }>();

  allowed(address: string, now = Date.now()): boolean {
    const w = this.wrong.get(address);
    if (!w) return true;
    if (now - w.at > LOCKED_MS) {
      this.wrong.delete(address);
      return true;
    }
    return w.count < MAX_WRONG;
  }

  failed(address: string, now = Date.now()): void {
    const w = this.wrong.get(address);
    this.wrong.set(address, { count: (w && now - w.at <= LOCKED_MS ? w.count : 0) + 1, at: now });
  }

  succeeded(address: string): void {
    this.wrong.delete(address);
  }
}

/**
 * Whether a request on a network address names a host a device may use: an IP address, this
 * computer's own name (with .local or .lan), or its own Tailscale name (tailscale.ts), never another
 * .ts.net name. Another site's name means a web page is trying to reach the dashboard through DNS rebinding.
 */
export function networkHostAllowed(host: string | undefined, computer = hostname(), tailscaleName?: string): boolean {
  if (!host) return false;
  const name = host.replace(/:\d+$/, "").toLowerCase();
  if (/^\[[0-9a-f:.]+\]$/.test(name) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(name)) return true;
  if (tailscaleName && name === tailscaleName.toLowerCase()) return true;
  const own = computer.toLowerCase();
  return [own, `${own}.local`, `${own}.lan`, `${own}.home`].includes(name);
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The page a device that is not signed in sees: one box for the code. */
export function signInPage(options: { error?: string } = {}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Sign in to Progressor</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
  main { width: min(26rem, calc(100% - 2rem)); padding: 1.5rem; border: 2px solid currentColor; border-radius: 12px; box-sizing: border-box; }
  h1 { font-size: 1.3rem; margin: 0 0 .5rem; }
  p { margin: 0 0 1rem; }
  label { display: block; font-weight: 600; margin-bottom: .25rem; }
  input { font: inherit; font-size: 1.4rem; letter-spacing: .15em; text-transform: uppercase; width: 100%; box-sizing: border-box; padding: .5rem .75rem; border: 2px solid currentColor; border-radius: 8px; background: Field; color: FieldText; }
  button { font: inherit; font-weight: 700; margin-top: .75rem; width: 100%; padding: .6rem; border: 2px solid currentColor; border-radius: 8px; background: CanvasText; color: Canvas; cursor: pointer; }
  .error { font-weight: 700; border-left: 4px solid currentColor; padding-left: .6rem; }
  .muted { opacity: .7; font-size: .9rem; }
</style>
</head>
<body>
<main>
  <h1>Sign in to Progressor</h1>
  <p>Scan the QR code in Settings &gt; Phone and network on the computer that runs Progressor, or type the code shown there.</p>
  ${options.error ? `<p class="error" role="alert">${escape(options.error)}</p>` : ""}
  <form method="post" action="/pair">
    <label for="code">Code</label>
    <input id="code" name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH" required autofocus>
    <button type="submit">Sign in</button>
  </form>
  <p class="muted" style="margin-top:1rem">This device then stays signed in for a year, until a new code is made.</p>
</main>
</body>
</html>`;
}

/** A QR code for a link, as an SVG picture. */
export function qrSvg(text: string): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true }).trim();
}
