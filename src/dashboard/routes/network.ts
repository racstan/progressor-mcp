// The dashboard on the Developer's network (network.ts), for Settings > Phone and network.
//   GET  /api/network            whether it is on, the addresses to open (home network or Tailscale) and
//                                this computer's Tailscale name; on this computer only, also the
//                                sign-in links, their QR codes and the code to type
//   POST /api/network/new-key    a new code, which signs every device out (this computer only)
import { readSettings, renewNetworkKey } from "../../settings.js";
import { DEFAULT_PORT } from "../../port.js";
import { pairCode, qrSvg } from "../network.js";
import { isTailscaleAddress } from "../tailscale.js";
import { isFromNetwork } from "../respond.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

/** Which network an address is on: Tailscale's (works away from home) or the home network's. */
export function addressKind(url: string, tailscaleIps: string[]): "home" | "tailscale" {
  const ip = new URL(url).hostname;
  return tailscaleIps.includes(ip) || isTailscaleAddress(ip) ? "tailscale" : "home";
}

function view(ctx: RouteContext) {
  const { enabled, key } = readSettings(ctx.settingsFile).network;
  const here = !isFromNetwork(ctx.req);
  const ts = enabled ? ctx.tailscale?.() : undefined;
  const addresses = (enabled ? (ctx.networkUrls?.() ?? []) : []).map((url) => ({ url, kind: addressKind(url, ts?.ips ?? []) }));
  const signInLink = (url: string | undefined) => (here && enabled && key && url ? `${url}pair?key=${key}` : undefined);
  const link = signInLink(addresses.find((a) => a.kind === "home")?.url);
  // on Tailscale: its HTTPS address when tailscale serve is set up (not through Funnel), else its 100.x address
  const tsUrl = ts?.name ? `http://${ts.name}:${ctx.port ?? DEFAULT_PORT}/` : undefined;
  const tsLink = signInLink((ts?.https && !ts.funnel ? ts.https : undefined) ?? addresses.find((a) => a.kind === "tailscale")?.url ?? tsUrl);
  return {
    enabled,
    addresses,
    /** Whether the page asking is on this computer (localhost), not on another device. */
    here,
    ...(here && enabled && key ? { code: pairCode(key) } : {}),
    ...(link ? { link, qr: qrSvg(link) } : {}),
    ...(ts?.name && tsUrl
      ? {
          tailscale: {
            name: ts.name,
            url: tsUrl,
            ...(ts.https ? { https: ts.https } : {}),
            ...(ts.funnel ? { funnel: true } : {}),
            ...(tsLink ? { link: tsLink, qr: qrSvg(tsLink) } : {}),
          },
        }
      : {}),
  };
}

/** What GET /api/network answers. */
export type NetworkView = ReturnType<typeof view>;

export const networkRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/network$/,
    handle(ctx) {
      ctx.json(200, view(ctx));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/network\/new-key$/,
    header: "network",
    handle(ctx) {
      if (isFromNetwork(ctx.req)) return ctx.json(403, { error: "A new code can only be made on the computer that runs Progressor." });
      renewNetworkKey(ctx.settingsFile);
      ctx.send("settings", { section: "network" });
      ctx.json(200, view(ctx));
    },
  },
];
