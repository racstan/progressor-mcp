// The AI usage tracker's data (usage.ts): how much AI you use across every project on this computer.
//   GET /api/usage   { off: true } when the feature is switched off, else the summary (UsageView)
// Reads the AI app's logs on this computer as a stream, only what is new; nothing leaves it.
import { readSettings } from "../../settings.js";
import { usageFileFor, usageSoon, usageView } from "../../usage.js";
import type { FeatureRoute } from "../routes.js";

/** How long the page waits for the whole count before it gets what is counted so far. */
const WAIT_MS = 1500;

export const usageRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/usage$/,
    async handle(ctx) {
      const { features, cost } = readSettings(ctx.settingsFile);
      if (features.usage === false) return ctx.json(200, { off: true });
      const { book, updating } = await usageSoon(usageFileFor(ctx.registryFile), WAIT_MS);
      ctx.json(200, { ...usageView(book, { now: Date.now(), prices: { input: cost.inputPrice, output: cost.outputPrice }, monthlyLimit: cost.monthlyLimit }), ...(updating ? { updating } : {}) });
    },
  },
];
