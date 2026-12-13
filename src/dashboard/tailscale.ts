// The dashboard over Tailscale (Settings > Phone and network): with Tailscale on this computer, a phone
// on the same tailnet opens the dashboard by this computer's Tailscale address (100.x, already one of
// the network addresses), by its own MagicDNS name (my-pc.tailnet.ts.net), or over HTTPS when
// `tailscale serve` passes https://my-pc.tailnet.ts.net on to the dashboard on this computer.
//
// The name is read from `tailscale status --json` now and then (every ten minutes while the dashboard
// is on the network, sooner when the Settings page or an unknown .ts.net name asks), never while a
// request waits. Only that exact name is let in; any other .ts.net name is refused like any other site.
import { execFile } from "node:child_process";

/** What is known of this computer on Tailscale: nothing when Tailscale is missing, stopped or logged out. */
export interface TailscaleSelf {
  /** Its MagicDNS name, such as my-pc.tail1234.ts.net. */
  name?: string;
  /** Its Tailscale IPv4 addresses. */
  ips: string[];
  /** The HTTPS address `tailscale serve` passes on to the dashboard, such as https://my-pc.tail1234.ts.net/. */
  https?: string;
  /** Whether Funnel puts that HTTPS address on the public internet (Progressor refuses requests through it). */
  funnel?: boolean;
}

/** Runs the tailscale program with these arguments: its output, or undefined when it is missing or fails. */
export type TailscaleRunner = (args: string[]) => Promise<string | undefined>;

const NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net$/;

/** Whether an IPv4 address is in Tailscale's range, 100.64.0.0/10. */
export function isTailscaleAddress(ip: string): boolean {
  const m = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}

const parse = (text: string): Record<string, unknown> | undefined => {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** This computer's name and addresses from `tailscale status --json`, while Tailscale is running. */
export function readStatus(text: string): TailscaleSelf {
  const status = parse(text);
  if (!status || status.BackendState !== "Running") return { ips: [] };
  const self = (status.Self ?? {}) as { DNSName?: unknown; TailscaleIPs?: unknown };
  const name = typeof self.DNSName === "string" ? self.DNSName.replace(/\.$/, "").toLowerCase() : "";
  const ips = Array.isArray(self.TailscaleIPs) ? self.TailscaleIPs.filter((ip): ip is string => typeof ip === "string" && isTailscaleAddress(ip)) : [];
  return { ...(NAME.test(name) && name.split(".").length > 2 ? { name } : {}), ips };
}

/**
 * The HTTPS address `tailscale serve --json` shows for this name when it passes it on to the dashboard's
 * port on this computer, and whether Funnel opens it to the public internet.
 */
export function readServe(text: string, name: string, port: number): Pick<TailscaleSelf, "https" | "funnel"> {
  const serve = parse(text);
  const web = (serve?.Web ?? {}) as Record<string, { Handlers?: Record<string, { Proxy?: unknown }> }>;
  const funnel = (serve?.AllowFunnel ?? {}) as Record<string, unknown>;
  for (const [where, site] of Object.entries(web)) {
    const at = where.lastIndexOf(":");
    if (where.slice(0, at).toLowerCase() !== name) continue;
    const toDashboard = Object.values(site?.Handlers ?? {}).some((h) => {
      try {
        const to = new URL(String(h?.Proxy ?? ""));
        return ["127.0.0.1", "localhost", "[::1]"].includes(to.hostname) && (to.port || "80") === String(port);
      } catch {
        return false;
      }
    });
    if (!toDashboard) continue;
    const httpsPort = where.slice(at + 1);
    return { https: `https://${name}${httpsPort === "443" ? "" : `:${httpsPort}`}/`, funnel: funnel[where] === true };
  }
  return {};
}

/** Where the tailscale program may be, when it is not on the PATH. */
const PROGRAMS =
  process.platform === "win32"
    ? ["tailscale", "C:\\Program Files\\Tailscale\\tailscale.exe"]
    : process.platform === "darwin"
      ? ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]
      : ["tailscale"];

/** Runs the real tailscale program, for at most a few seconds. */
export const runTailscale: TailscaleRunner = async (args) => {
  for (const program of PROGRAMS) {
    const out = await new Promise<string | undefined | "missing">((done) => {
      execFile(program, args, { timeout: 4000, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout) => {
        if ((err as NodeJS.ErrnoException | null)?.code === "ENOENT") return done("missing");
        done(err ? undefined : String(stdout));
      });
    });
    if (out !== "missing") return out;
  }
  return undefined;
};

/** How long what was read is kept before it is read again, and how soon it may be read again when asked to. */
const KEEP_MS = 10 * 60_000;
const SOON_MS = 30_000;

/** This computer on Tailscale, read now and then in the background and kept in between. */
export class TailscaleWatch {
  private known: TailscaleSelf = { ips: [] };
  private lookedAt = -Infinity;
  private lookedFor = 0;
  private looking: Promise<void> | undefined;

  constructor(private readonly run: TailscaleRunner = runTailscale) {}

  /** What was last read; nothing until the first look. */
  current(): TailscaleSelf {
    return this.known;
  }

  /** Reads it again when it is ten minutes old, or the dashboard moved to another port. */
  refresh(port: number, now = Date.now()): Promise<void> {
    return this.lookIfOlder(port, now, KEEP_MS);
  }

  /** Reads it again when it is half a minute old: the Settings page is open, or an unknown .ts.net name came in. */
  soon(port: number, now = Date.now()): Promise<void> {
    return this.lookIfOlder(port, now, SOON_MS);
  }

  private lookIfOlder(port: number, now: number, ms: number): Promise<void> {
    if (this.looking) return this.looking;
    if (port === this.lookedFor && now - this.lookedAt < ms) return Promise.resolve();
    this.lookedAt = now;
    this.lookedFor = port;
    this.looking = this.look(port).finally(() => (this.looking = undefined));
    return this.looking;
  }

  private async look(port: number): Promise<void> {
    try {
      const self = readStatus((await this.run(["status", "--json"])) ?? "");
      const serve = self.name ? readServe((await this.run(["serve", "status", "--json"])) ?? "", self.name, port) : {};
      this.known = { ...self, ...serve };
    } catch {
      this.known = { ips: [] };
    }
  }
}
