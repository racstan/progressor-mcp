// Bundles the command line program into dist/cli.js, with the parts it loads only when needed in
// dist/chunks/ (memory rule s11: all of Progressor in 50 MB). The shared background process, the
// stdio forwarder and the hooks all run this file. One minified file instead of some hundred
// commented ones keeps about 6 MB less in memory: Node holds every file's source text and a table of
// its lines. tsc's dist/*.js stay beside it for the library (dist/index.js) and the scripts.
import { rmSync } from "node:fs";
import * as esbuild from "esbuild";

/**
 * Two parts of the MCP library Progressor never uses, left out of the bundle:
 * - its JSON Schema checker (ajv), which every chat's server builds anew and which only checks
 *   the answers to elicitation, a request Progressor never makes;
 * - zod 3, which it loads only to build tool schemas written with zod 3 (Progressor's use zod 4).
 */
const leaveOut = {
  name: "leave-out",
  setup(build) {
    build.onResolve({ filter: /validation\/ajv-provider\.js$/ }, () => ({ path: "ajv-provider", namespace: "left-out" }));
    build.onResolve({ filter: /^zod\/v3$/ }, () => ({ path: "zod-v3", namespace: "left-out" }));
    build.onLoad({ filter: /^ajv-provider$/, namespace: "left-out" }, () => ({
      contents: "export class AjvJsonSchemaValidator { getValidator() { return (data) => ({ valid: true, data, errorMessage: undefined }); } }",
      loader: "js",
    }));
    build.onLoad({ filter: /^zod-v3$/, namespace: "left-out" }, () => ({
      contents: 'export const ZodFirstPartyTypeKind = {}; export function object() { throw new Error("Progressor\'s build has no zod 3: write tool schemas with zod 4."); }',
      loader: "js",
    }));
  },
};

rmSync("dist/chunks", { recursive: true, force: true });
await esbuild.build({
  plugins: [leaveOut],
  entryPoints: { cli: "src/cli.ts" },
  outdir: "dist",
  chunkNames: "chunks/[name]-[hash]",
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node22",
  minify: true,
  // packages that are written as CommonJS call require(); an ES module has none of its own
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  loader: { ".md": "text" },
  logLevel: "warning",
});
