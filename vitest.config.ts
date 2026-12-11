import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  // A .md file imports as its text, as in the page's build (CHANGELOG.md for What's new).
  plugins: [{ name: "markdown-text", transform: (code: string, id: string) => (id.endsWith(".md") ? `export default ${JSON.stringify(code)};` : undefined) }],
  // .claude/worktrees holds helper agents' copies of the repo, with their own tests; the model check's
  // sample project has tests of its own for the AI under test to run.
  // Many tests start servers or build large plans: about a second alone, but a full parallel run on a
  // busy machine can pass the 5 s default, so each test gets 20 s.
  test: { setupFiles: ["test/setup.ts"], exclude: [...configDefaults.exclude, ".claude/**", "scripts/model-check/fixture/**"], testTimeout: 20_000 },
});
