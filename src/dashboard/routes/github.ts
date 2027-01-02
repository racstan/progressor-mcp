// Whether this computer can reach GitHub (githubStatus.ts), for Settings › Connections › GitHub.
//   POST /api/github/check   {project?} looks at gh (installed, signed in as whom) and the project's git remote now
//
// A POST, so only the dashboard's own page can ask: it runs commands, and is asked only when the section is
// opened or "Check again" is pressed.
import { type CiDeps, realCiDeps } from "../../ci.js";
import { checkGithub } from "../../githubStatus.js";
import type { FeatureRoute, HubContext } from "../routes.js";

let realDeps: CiDeps | undefined;
const inertDeps: CiDeps = { run: async () => undefined, fetchJson: async () => undefined, now: () => Date.now() };
const depsOf = (hub: Pick<HubContext, "ci">) => hub.ci ?? (process.env.VITEST ? inertDeps : (realDeps ??= realCiDeps()));

export const githubRoutes: FeatureRoute[] = [
  {
    method: "POST",
    pattern: /^\/api\/github\/check$/,
    header: "github",
    async handle(ctx) {
      const body = await ctx.body();
      if (!body) return;
      const id = typeof body.project === "string" ? body.project : undefined;
      const project = id ? ctx.project(id) : undefined;
      ctx.json(200, await checkGithub(project?.root ?? process.cwd(), depsOf(ctx), process.platform));
    },
  },
];
