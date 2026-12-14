// Bundles the dashboard page (src/ui) into dist/ui, which the MCP server serves. React is bundled in,
// so the published package needs nothing extra at runtime. `--watch` rebuilds on change.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
mkdirSync("dist/ui/icons", { recursive: true });
// manifest.webmanifest and icons/ let the browser install the dashboard as its own app window.
for (const f of ["index.html", "styles.css", "favicon.png", "logo.png", "manifest.webmanifest"]) copyFileSync(`src/ui/${f}`, `dist/ui/${f}`);
for (const f of readdirSync("src/ui/icons")) copyFileSync(`src/ui/icons/${f}`, `dist/ui/icons/${f}`);

const options = {
  entryPoints: ["src/ui/main.tsx"],
  outfile: "dist/ui/app.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  // CHANGELOG.md, shown as What's new in Help.
  loader: { ".md": "text" },
  minify: !watch,
  sourcemap: watch,
  define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
  logLevel: "info",
};
if (watch) await (await esbuild.context(options)).watch();
else await esbuild.build(options);
