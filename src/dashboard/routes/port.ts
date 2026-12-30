// The port Progressor answers on, for Settings › Advanced (port.ts, addresses.ts).
//   GET  /api/port              the port, a free one to suggest, and what still connects to another one
//   POST /api/port {port, look} moves the dashboard there; `look` is what the page keeps in the browser
//                               (theme, sort orders), which a browser keeps per address
//   GET  /api/port/look         that, once, for the page at the new address
//   POST /api/port/move         puts the new address in the AI apps' and projects' settings
import { createServer } from "node:net";
import { portProblem } from "../../port.js";
import { isFromNetwork } from "../respond.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

const free = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const s = createServer();
    s.once("error", () => done(false));
    s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
  });

/** A port nothing listens on, from a range no well-known program and no system's temporary ports use. */
export async function freePort(random = Math.random): Promise<number | undefined> {
  for (let i = 0; i < 20; i++) {
    const port = 20000 + Math.floor(random() * 12000);
    if (!portProblem(port) && (await free(port))) return port;
  }
  return undefined;
}

async function view(ctx: RouteContext) {
  const here = !isFromNetwork(ctx.req);
  const uses = here ? (ctx.ports?.uses() ?? []) : [];
  const answering = new Set(ctx.ports?.answering() ?? []);
  const others = [...new Set([...answering, ...uses.map((u) => u.port)])].sort((a, b) => a - b);
  return {
    port: ctx.port,
    /** Whether the page asking is on this computer, not on another device. */
    here,
    /** PROGRESSOR_PORT decides the port. */
    forced: ctx.ports?.forced ?? true,
    suggestion: here ? await freePort() : undefined,
    /** Other ports still used: whether Progressor answers there too, and by what. */
    others: here ? others.map((port) => ({ port, answering: answering.has(port), usedBy: [...new Set(uses.filter((u) => u.port === port).map((u) => u.where))] })) : [],
  };
}

/** What GET /api/port answers. */
export type PortView = Awaited<ReturnType<typeof view>>;

/** What a page's browser kept, waiting for the same page at the new address. */
let carried: { at: number; look: Record<string, string> } | undefined;
const CARRY_MS = 60_000;

const lookOf = (v: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter((e): e is [string, string] => e[0].startsWith("progressor.") && typeof e[1] === "string"));

const refuse = (ctx: RouteContext): boolean => {
  if (isFromNetwork(ctx.req)) ctx.json(403, { error: "This can only be changed on the computer that runs Progressor." });
  else if (!ctx.ports) ctx.json(409, { error: "This dashboard can't change its port." });
  else return false;
  return true;
};

export const portRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/port$/,
    async handle(ctx) {
      ctx.json(200, await view(ctx));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/port\/look$/,
    handle(ctx) {
      const look = !isFromNetwork(ctx.req) && carried && Date.now() - carried.at < CARRY_MS ? carried.look : {};
      if (!isFromNetwork(ctx.req)) carried = undefined;
      ctx.json(200, look);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/port$/,
    header: "port",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body || refuse(ctx)) return;
      if (ctx.ports!.forced) return ctx.json(409, { error: "PROGRESSOR_PORT sets the port on this computer. Change or remove it there, and restart Progressor." });
      const problem = portProblem(body.port) ?? (await ctx.ports!.change(body.port as number));
      if (problem) return ctx.json(400, { error: problem });
      carried = { at: Date.now(), look: lookOf(body.look) };
      ctx.json(200, { port: body.port });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/port\/move$/,
    header: "port",
    async handle(ctx) {
      if (refuse(ctx)) return;
      const result = await ctx.ports!.moveFiles();
      ctx.json(200, { ...result, view: await view(ctx) });
    },
  },
];
