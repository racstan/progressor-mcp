// The AI usage tracker's data (usage.ts): how much AI you use across every project on this computer.
//   GET /api/usage   { off: true } when the feature is switched off, else the summary (UsageView)
// Reads the AI app's logs on this computer as a stream, only what is new; nothing leaves it.
import { readSettings } from "../../settings.js";
import { refreshUsage, usageFileFor, usageView } from "../../usage.js";
import type { FeatureRoute } from "../routes.js";

export const usageRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/usage$/,
    async handle(ctx) {
      const { features, cost } = readSettings(ctx.settingsFile);
      if (features.usage === false) return ctx.json(200, { off: true });
      const book = await refreshUsage(usageFileFor(ctx.registryFile));
      ctx.json(200, usageView(book, { now: Date.now(), prices: { input: cost.inputPrice, output: cost.outputPrice }, monthlyLimit: cost.monthlyLimit }));
    },
  },
];
