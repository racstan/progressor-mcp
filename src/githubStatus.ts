// Whether Progressor can reach GitHub from this computer, for Settings › Connections › GitHub.
//
// GitHub is used in two places, both optional: pull requests and checks on goals (ci.ts, through the
// `gh` command) and Plan sync's private repository (sync/connect.ts, also through `gh`). Both need `gh`
// installed and signed in; pull requests and checks also need the project's git remote to be on GitHub.
// Looked at only when the section is opened: nothing here polls. Never reads or shows a token.
import { type CiDeps, parseRemotes } from "./ci.js";

export interface InstallStep {
  /** What to run it with, such as "winget". */
  label: string;
  command: string;
}

export interface GithubView {
  installed: boolean;
  version?: string;
  signedIn: boolean;
  /** The signed-in account's name (never a token). */
  account?: string;
  /** The project's git remote: on GitHub, on another host, or none. */
  remote: { state: "github"; repo: string } | { state: "other" | "none" };
  /** gh installed and signed in (the project's remote is only needed for pull requests and checks). */
  ready: boolean;
  install: InstallStep[];
  login: string;
}

export function parseGhVersion(text: string | undefined): string | undefined {
  return /gh version (\d+(?:\.\d+)*)/.exec(text ?? "")?.[1];
}

/** The signed-in account in `gh auth status` output; undefined when signed out, `{}` when signed in with no name found. */
export function parseAuthStatus(text: string | undefined): { account?: string } | undefined {
  if (text === undefined) return undefined;
  if (text.trim() === "") return {};
  const blocks = text.split(/\n\s*\n/);
  const found: { account: string; active: boolean }[] = [];
  for (const block of blocks) {
    const m = /Logged in to \S+ (?:account|as) ([\w.-]+)/.exec(block);
    if (m) found.push({ account: m[1]!, active: /Active account: true/.test(block) });
  }
  if (found.length === 0) return /not logged in/i.test(text) ? undefined : {};
  return { account: (found.find((f) => f.active) ?? found[found.length - 1]!).account };
}

/** How to install gh and sign in, for the system given (process.platform). */
export function connectSteps(platform: string): { install: InstallStep[]; login: string } {
  const install: InstallStep[] =
    platform === "win32"
      ? [{ label: "Windows (winget)", command: "winget install --id GitHub.cli" }]
      : platform === "darwin"
        ? [{ label: "macOS (Homebrew)", command: "brew install gh" }]
        : [
            { label: "Debian, Ubuntu (apt)", command: "sudo apt install gh" },
            { label: "Fedora (dnf)", command: "sudo dnf install gh" },
          ];
  return { install, login: "gh auth login" };
}

/** Looks at gh and the project's remotes. `deps.run` gives the output, or undefined when the command failed. */
export async function checkGithub(root: string, deps: CiDeps, platform: string): Promise<GithubView> {
  const version = parseGhVersion(await deps.run("gh", ["--version"], root));
  const installed = version !== undefined;
  const auth = installed ? parseAuthStatus(await deps.run("gh", ["auth", "status"], root)) : undefined;
  // origin first: git lists remotes by name, so another remote (a private copy) could otherwise come first
  const lines = ((await deps.run("git", ["remote", "-v"], root)) ?? "").split(/\r?\n/);
  const repo = parseRemotes([...lines.filter((l) => l.startsWith("origin")), ...lines.filter((l) => !l.startsWith("origin"))].join("\n"));
  const gh = repo.find((r) => r.kind === "github");
  const remote: GithubView["remote"] = gh ? { state: "github", repo: `${gh.owner}/${gh.repo}` } : { state: repo.length ? "other" : "none" };
  // a remote that is not on GitHub (or a Gitea host) shows as "other"; parseRemotes only lists GitHub and Gitea ones
  const signedIn = !!auth;
  return {
    installed,
    ...(version ? { version } : {}),
    signedIn,
    ...(auth?.account ? { account: auth.account } : {}),
    remote,
    ready: installed && signedIn,
    ...connectSteps(platform),
  };
}
