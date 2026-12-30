// Where the plans that all computers share are kept (plan sync), as one round sees it (run.ts): a private
// git repo (here) or a folder that a cloud app such as Dropbox keeps on every computer (folder.ts).
// Either way a round works in `dir`, a folder on this computer that holds one folder per project key,
// showing the others' version; the round writes the merged plans there, and the store passes them on.
// A version is named by a string: a commit, or a plan's own version in a shared folder.
import { join } from "node:path";
import { ROADMAP_FILE } from "../project.js";
import { type Run, isRefused } from "./connect.js";

/** A round can't go on, for a reason said as it is, with no "hit a problem" around it. */
export class SyncStop extends Error {}

export interface Sent {
  pushed: boolean;
  /** Another computer's changes came in between: merge once more now. */
  again: boolean;
  pending: number;
  problem?: string;
  /** Another computer is merging the same change now; its result is taken next time. */
  waiting?: boolean;
}

export interface Store {
  dir: string;
  /** The file that remembers which version each project was last merged with. */
  synced: string;
  offline: boolean;
  /** Why the others' newest version could not be had; the round goes on with the last one known. */
  problem?: string;
  /** Gets the others' newest version and shows it in `dir`. */
  open(): Promise<void>;
  /** The keys that hold a plan. */
  plans(): Promise<string[]>;
  /** The others' version of a key, as shown in `dir`. */
  theirs(key: string): string | undefined;
  /** The version to compare with, for a key last merged at `version`: that one, or the last both sides had. */
  base(key: string, version: string): Promise<string | undefined>;
  /** Shows an older version of these keys in `dir`, until back(). */
  show(version: string, keys: string[]): Promise<void>;
  back(): Promise<void>;
  /** When a file last changed in the others' version. */
  time(key: string, rel: string): Promise<number | undefined>;
  /** Whether this computer changed the file after the version `since`. */
  changedBy(key: string, rel: string, since: string | undefined, computer: string): Promise<boolean>;
  /** The computer that last changed the file. */
  last(key: string, rel: string): Promise<string | undefined>;
  /** Takes what `dir` now holds for these keys as this computer's version; whether anything changed. */
  save(keys: string[], who: { host: string; id: string; talk: boolean }): Promise<boolean>;
  /** Passes it on to the others. */
  send(): Promise<Sent>;
  /** This computer's version of a key, once sent. */
  mine(key: string): string | undefined;
}

const OFFLINE = "Can't reach GitHub; your changes will sync when you're back online.";
const REFUSED =
  "GitHub didn't let this computer into your plans repository. Sign in with `gh auth login`, then `gh auth setup-git`, and sync again. " +
  "If you are signed in, check that the repository still exists and that this account may change it.";

/** git's own words for a failed connection, short enough to show. */
const reason = (message: string): string => {
  const line = message.split("\n").map((l) => l.trim()).filter(Boolean).find((l) => /^(fatal|error):/i.test(l)) ?? message.split("\n")[0] ?? "";
  return line.replace(/^(fatal|error):\s*/i, "").slice(0, 200);
};

/** The remote branch to use: main, else the only one there is. */
function pickBranch(refs: Map<string, string>): string {
  if (refs.has("main")) return "main";
  const names = [...refs.keys()];
  return names.length === 1 ? names[0]! : "main";
}

/** The computer a commit says it was made on. */
const COMPUTER_LINE = /^Computer: ([a-f0-9]{8,32})\s*$/m;

/** The plans repo: `dir` is a clone of it. Never uses git's own merge, so its history is a straight line. */
export function gitStore(dir: string, run: Run, retryMs = 3000): Store {
  const g = (args: string[]) => run("git", ["-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...args], dir);
  let tip: string | undefined;
  let branch = "main";
  let head: string | undefined;
  let refused = false;
  const good = new Map<string, boolean>();
  const times = new Map<string, number>();
  let made: { sha: string; files: string[] }[] | undefined;

  /** Puts the clone's files as they are in a commit; with none, there are no files. */
  const checkout = async (sha: string | undefined): Promise<void> => {
    if (sha) await g(["reset", "--hard", "-q", sha]);
    else await g(["rm", "-r", "-f", "-q", "--ignore-unmatch", "."]).catch(() => "");
    await g(["clean", "-f", "-d", "-q"]).catch(() => "");
  };
  const remoteRefs = async (): Promise<Map<string, string>> => {
    const refs = new Map<string, string>();
    const out = await g(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/remotes/origin"]).catch(() => "");
    for (const line of out.split("\n")) {
      const m = /^origin\/(\S+) ([0-9a-f]+)$/.exec(line.trim());
      if (m && m[1] !== "HEAD") refs.set(m[1]!, m[2]!);
    }
    return refs;
  };
  /** The commits this clone made itself, newest first, with the files each changed. One pass for every key: its own log grows by a few lines a round, so a search per key took half a minute each. */
  const madeHere = async (): Promise<{ sha: string; files: string[] }[]> => {
    const out = await g(["log", "-g", "--format=%x00%H", "--name-only", "--grep-reflog=^commit", "HEAD"]).catch(() => "");
    return out.split("\0").slice(1).map((c) => {
      const [sha = "", ...files] = c.split("\n").filter(Boolean);
      return { sha, files };
    });
  };
  const inHistory = async (sha: string) => tip !== undefined && (sha === tip || (await g(["merge-base", "--is-ancestor", sha, tip]).then(() => true, () => false)));

  const store: Store = {
    dir,
    synced: join(dir, ".git", "progressor-synced.json"),
    offline: false,
    async open() {
      const before = await remoteRefs();
      for (let tries = 1; ; tries++) {
        try {
          await g(["fetch", "--quiet", "origin"]);
          break;
        } catch (e) {
          refused = isRefused((e as Error).message);
          // a connection that drops for a moment is not "offline": tried once more first
          if (!refused && tries < 2) {
            await new Promise((r) => setTimeout(r, retryMs));
            continue;
          }
          store.offline = !refused;
          store.problem = refused ? REFUSED : `${OFFLINE} (git: ${reason((e as Error).message)})`;
          break;
        }
      }
      const refs = store.problem ? before : await remoteRefs();
      branch = pickBranch(refs);
      tip = refs.get(branch);
      await checkout(tip);
    },
    async plans() {
      if (!tip) return [];
      return (await g(["ls-files", "-z", "--", `:(glob)**/${ROADMAP_FILE}`])).split("\0").map((f) => f.slice(0, -ROADMAP_FILE.length - 1)).filter(Boolean);
    },
    theirs: () => tip,
    async base(key, version) {
      // An older version noted no commit per key: the last one this clone made for it is one both sides had.
      const sha = version || (made ??= await madeHere()).find((c) => c.files.some((f) => f.startsWith(`${key}/`)))?.sha;
      if (!sha) return undefined;
      if (!good.has(sha)) good.set(sha, await inHistory(sha));
      return good.get(sha) ? sha : undefined;
    },
    show: (version) => checkout(version),
    back: () => checkout(tip),
    async time(key, rel) {
      const id = `${key}/${rel}`;
      if (times.has(id)) return times.get(id);
      const out = await g(["log", "-1", "--format=%ct", tip!, "--", id]).catch(() => "");
      const t = Number(out.trim()) * 1000;
      if (t > 0) times.set(id, t);
      return t > 0 ? t : undefined;
    },
    async changedBy(key, rel, since, computer) {
      if (!tip) return false;
      const log = await g(["log", "--format=%B%x00", since ? `${since}..${tip}` : tip, "--", `${key}/${rel}`]).catch(() => "");
      return log.split("\0").some((body) => COMPUTER_LINE.exec(body)?.[1] === computer);
    },
    async last(key, rel) {
      const body = tip ? await g(["log", "-1", "--format=%B", tip, "--", `${key}/${rel}`]).catch(() => "") : "";
      return COMPUTER_LINE.exec(body)?.[1];
    },
    async save(_keys, { host, id }) {
      await g(["add", "-A"]);
      if (!(await g(["status", "--porcelain"])).trim()) return false;
      await g(["-c", "user.name=Progressor", "-c", "user.email=progressor@localhost", "commit", "-q", "-m", `Sync from ${host}`, "-m", `Computer: ${id}`]);
      return true;
    },
    async send() {
      const n = await g(["rev-list", "--count", tip ? `origin/${branch}..HEAD` : "HEAD"]).catch(() => "0");
      const pending = Number(n.trim()) || 0;
      if (store.problem || !pending) return { pushed: false, again: false, pending, problem: store.problem };
      try {
        await g(["push", "--quiet", "origin", `HEAD:${branch}`]);
        head = (await g(["rev-parse", "HEAD"])).trim();
        return { pushed: true, again: false, pending: 0 };
      } catch (e) {
        const no = isRefused((e as Error).message);
        return { pushed: false, again: !no, pending, problem: no ? REFUSED : "Couldn't upload your plan changes just now; Progressor will try again shortly." };
      }
    },
    mine: () => head,
  };
  return store;
}
