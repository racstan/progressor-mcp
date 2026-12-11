// The dashboard on the Developer's network (network.ts), for Settings > Phone and network.
//   GET  /api/network            whether it is on and the addresses to open; on this computer only,
//                                also the sign-in link, its QR code and the code to type
//   POST /api/network/new-key    a new code, which signs every device out (this computer only)
import { readSettings, renewNetworkKey } from "../../settings.js";
import { pairCode, qrSvg } from "../network.js";
import { isFromNetwork } from "../respond.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

function view(ctx: RouteContext) {
  const { enabled, key } = readSettings(ctx.settingsFile).network;
  const addresses = enabled ? (ctx.networkUrls?.() ?? []) : [];
  const here = !isFromNetwork(ctx.req);
  const link = here && enabled && key && addresses[0] ? `${addresses[0]}pair?key=${key}` : undefined;
  return {
    enabled,
    addresses,
    /** Whether the page asking is on this computer (localhost), not on another device. */
    here,
    ...(here && enabled && key ? { code: pairCode(key) } : {}),
    ...(link ? { link, qr: qrSvg(link) } : {}),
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
