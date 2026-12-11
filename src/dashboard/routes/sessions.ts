// The AI chats working on a project right now (liveSessions.ts) and its subagents against the limit.
//   GET /api/projects/:id/sessions   { sessions, apps, subagents: { busy, limit } }
// `apps` has one card per app without hooks (apps.ts). Reads only, from the heartbeat records beside the project list.
import { appCard } from "../../apps.js";
import { globalFileFor, readGlobal } from "../../globalRules.js";
import { liveSessions } from "../../liveSessions.js";
import { defaultServersDir, listServers } from "../../servers.js";
import type { FeatureRoute } from "../routes.js";

export const sessionRoutes: FeatureRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/projects\/([^/]+)\/sessions$/,
    handle(ctx) {
      const project = ctx.project(ctx.match[1]!);
      if (!project) throw new Error("No such project on the dashboard.");
      const sessions = liveSessions(project, listServers(defaultServersDir(ctx.registryFile)));
      const { busy, limit } = project.helperLoad({ chats: sessions, global: readGlobal(globalFileFor(ctx.registryFile)).rules });
      // One card per app, however many chats it has: what works there, what is missing, what to do.
      const cards = new Map<string, NonNullable<ReturnType<typeof appCard>>>();
      for (const s of sessions) {
        const card = s.app && appCard(s.app);
        if (card) cards.set(card.label, card);
      }
      ctx.json(200, { sessions, apps: [...cards.values()], helpers: { busy, ...(limit !== undefined ? { limit } : {}) } });
    },
  },
];
