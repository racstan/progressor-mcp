// Webhooks (webhooks.ts) on Settings › Notifications › Webhooks. Only on the computer that runs Progressor: a device
// on the network can neither read the secrets nor change where events go.
//   GET  /api/webhooks                       { enabled, hooks } with each address's secret
//   POST /api/webhooks/add         {url}            adds an address with a new secret, every event on
//   POST /api/webhooks/update      {id, url?, events?}
//   POST /api/webhooks/remove      {id}
//   POST /api/webhooks/new-secret  {id}             a new secret (the receiver must be given it)
//   POST /api/webhooks/test        {id}             sends a test now: { ok, attempts, status?, error? }
// Each change answers like GET.
import { readSettings, writeSettings } from "../../settings.js";
import { MAX_HOOKS, WEBHOOK_EVENTS, type Webhook, type WebhookEvent, isWebhookUrl, newSecret, newWebhook, sendTestWebhook } from "../../webhooks.js";
import { isFromNetwork } from "../respond.js";
import type { FeatureRoute, RouteContext } from "../routes.js";

const local = (ctx: RouteContext): boolean => {
  if (!isFromNetwork(ctx.req)) return true;
  ctx.json(403, { error: "Webhooks can only be seen and changed on the computer that runs Progressor." });
  return false;
};

const current = (ctx: RouteContext) => readSettings(ctx.settingsFile).webhooks;

function save(ctx: RouteContext, hooks: Webhook[]): void {
  writeSettings(ctx.settingsFile, "webhooks", { hooks });
  ctx.send("settings", { section: "webhooks" });
  ctx.json(200, current(ctx));
}

/** The body's hook ID and the hooks with it found; answers 404 and gives undefined when there is none. */
async function target(ctx: RouteContext): Promise<{ body: Record<string, unknown>; hooks: Webhook[]; index: number } | undefined> {
  const body = await ctx.body();
  if (!body) return undefined;
  const hooks = current(ctx).hooks;
  const index = hooks.findIndex((h) => h.id === body.id);
  if (index < 0) {
    ctx.json(404, { error: "No such webhook. Reload the page." });
    return undefined;
  }
  return { body, hooks, index };
}

export const webhookRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/webhooks$/,
    handle(ctx) {
      if (local(ctx)) ctx.json(200, current(ctx));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/webhooks\/add$/,
    header: "webhooks",
    async handle(ctx) {
      if (!local(ctx)) return;
      const body = await ctx.body();
      if (!body) return;
      const url = typeof body.url === "string" ? body.url.trim() : "";
      if (!isWebhookUrl(url)) return ctx.json(400, { error: "A webhook address starts with https:// or http://." });
      const hooks = current(ctx).hooks;
      if (hooks.length >= MAX_HOOKS) return ctx.json(400, { error: `At most ${MAX_HOOKS} webhook addresses.` });
      save(ctx, [...hooks, newWebhook(url)]);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/webhooks\/update$/,
    header: "webhooks",
    async handle(ctx) {
      if (!local(ctx)) return;
      const t = await target(ctx);
      if (!t) return;
      const hook = { ...t.hooks[t.index]!, events: { ...t.hooks[t.index]!.events } };
      if (t.body.url !== undefined) {
        const url = typeof t.body.url === "string" ? t.body.url.trim() : "";
        if (!isWebhookUrl(url)) return ctx.json(400, { error: "A webhook address starts with https:// or http://." });
        hook.url = url;
      }
      const events = t.body.events;
      if (events && typeof events === "object")
        for (const [k, v] of Object.entries(events)) if ((WEBHOOK_EVENTS as readonly string[]).includes(k) && typeof v === "boolean") hook.events[k as WebhookEvent] = v;
      save(ctx, t.hooks.map((h, i) => (i === t.index ? hook : h)));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/webhooks\/remove$/,
    header: "webhooks",
    async handle(ctx) {
      if (!local(ctx)) return;
      const t = await target(ctx);
      if (t) save(ctx, t.hooks.filter((_, i) => i !== t.index));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/webhooks\/new-secret$/,
    header: "webhooks",
    async handle(ctx) {
      if (!local(ctx)) return;
      const t = await target(ctx);
      if (t) save(ctx, t.hooks.map((h, i) => (i === t.index ? { ...h, secret: newSecret() } : h)));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/webhooks\/test$/,
    header: "webhooks",
    async handle(ctx) {
      if (!local(ctx)) return;
      const t = await target(ctx);
      if (!t) return;
      const origin = `http://${ctx.req.headers.host ?? `localhost:${ctx.port}`}`;
      // one try only: the person is waiting for the answer
      const result = await sendTestWebhook(t.hooks[t.index]!, origin, { sleep: async () => undefined, tries: 1 });
      ctx.json(result.ok ? 200 : 502, result);
    },
  },
];
