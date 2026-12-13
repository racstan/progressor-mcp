// The small interface every AI app's reader sits behind (src/usageApps/<app>.ts). The readers follow
// ccusage's open-source readers (https://github.com/ryoppippi/ccusage, MIT licence, Copyright (c) ryoppippi
// and contributors) for where each app keeps its logs, how a reply's tokens are read and how repeats are dropped.
import type { Usage } from "../cost.js";
import type { AppId } from "./names.js";

/** Where a reader has got to in one log (or database table): what it read, and what it needs to carry on from there. */
export interface FilePlace {
  /** Bytes read so far (a log that grows), or the size last read (a file that is rewritten). */
  offset: number;
  /** A rewritten file's last change, so an unchanged one is not read again. */
  mtime?: number;
  /** Whatever the reader keeps between runs (a chat's model so far, the totals seen so far, a database cursor). */
  state?: Record<string, unknown>;
}

/** One reply (or one day's use of one model) an app's reader found. */
export interface AppReply {
  /** Milliseconds since 1970 of the reply. */
  time: number;
  model: string;
  usage: Usage;
  /** The folder it ran in, when the app says. */
  cwd?: string;
  /** What names the reply in its app (unique within the app): a reply seen twice counts once. */
  id?: string;
}

export interface AppContext {
  /** The user's home folder. */
  home: string;
  env: NodeJS.ProcessEnv;
  /** The place kept for a log (marks it as still there, so places of deleted logs are dropped). */
  place(rel: string): FilePlace;
  add(reply: AppReply): void;
  /** Reads the lines a growing log gained since its place (whole lines only), skipping any that holds none of `has`. */
  readLines(path: string, rel: string, onLine: (line: string, place: FilePlace) => void, has?: string[]): Promise<void>;
  /** Reads a file that is rewritten as a whole (JSON), when it changed since last time; undefined when unchanged, missing or too big. */
  readJson(path: string, rel: string): { value: unknown; place: FilePlace } | undefined;
  /** Gives the event loop back, so the dashboard answers between pieces of work. */
  breathe(): Promise<void>;
}

export interface UsageApp {
  id: AppId;
  /** Reads what is new into the book; an app that is not installed finds nothing and costs nothing. */
  scan(ctx: AppContext): Promise<void>;
}
