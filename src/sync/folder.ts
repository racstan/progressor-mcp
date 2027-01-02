// Plan sync through a folder that something else keeps the same on every computer: Dropbox, OneDrive,
// MEGA, Google Drive, Syncthing, a network drive, or a disk two systems share. Progressor signs in to nothing.
//
// Two computers writing one file is what makes such apps lose changes or leave "conflicted copy" files,
// so no file here ever has two writers. Each computer has a folder of its own in it:
//   progressor-plans.json         says this is a plans folder; without it nothing is written (a disk that isn't there)
//   computers/<id>/head.json      which version of each plan that computer has; written last
//   computers/<id>/packs/<hash>   one plan's files, packed
//   computers/<id>/big/<hash>     a picture or another large file
// Everything is named by its content or read whole and checked, so a file still on its way is only waited for.
//
// Each plan has a version: a count per computer of the changes that went into it. One version is newer
// than another when no count in it is lower; when each has a higher one, both computers changed the
// plan, and run.ts merges them, from the last version both had. This computer keeps the versions it
// has seen in `<dir>/.store`, so nothing but the newest has to stay in the shared folder.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { ROADMAP_FILE } from "../project.js";
import { type ClashChoice, COMPUTER_ID, computerId, newComputerId, readRepoChoice } from "./computers.js";
import { breathe, writeWhole } from "./files.js";
import { validKey } from "./identity.js";
import { type Store, SyncStop } from "./store.js";

export const MARKER = "progressor-plans.json";
/** The folder Progressor makes inside the one that was picked. */
export const FOLDER_NAME = "Progressor plans";
const GLOBAL_KEY = ".global";
const FORMAT = 1;
/** Files larger than this, and pictures, are kept beside the pack, so a small change to the plan does not send them again. */
const BIG = 256 * 1024;
/** After both changed a plan, how long the one with the higher ID leaves the merging to the other, if that one is busy now. */
const TURN_MS = 120_000;
/** How long to wait for a file a cloud app fetches only when it is read. */
const READ_MS = 60_000;
/** Versions of a plan kept on this computer to compare with. */
const KEEP_VERSIONS = 30;
/** How long another computer's files may be on their way before it is called a problem. */
const LATE_MS = 10 * 60_000;
const MAX_PACK = 256 * 1024 * 1024;

type Counts = Record<string, number>;
interface Version {
  v: Counts;
  /** The files' names and contents in one hash: equal means the same plan. */
  tree: string;
  pack: string;
  big: string[];
}
interface Head {
  format: number;
  computer: string;
  name: string;
  at: number;
  keys: Record<string, Version>;
  choice?: ClashChoice;
}
/** One file in a pack: its hash, its text or bytes (or neither: kept in big/), and who changed it when. */
interface Entry {
  h: string;
  t?: string;
  b?: string;
  at: number;
  by: string;
  who: Counts;
}
type Pack = Record<string, Entry>;

const sha = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");
const HASH = /^[0-9a-f]{64}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** a holds everything b does. */
const covers = (a: Counts, b: Counts): boolean => Object.entries(b).every(([id, n]) => (a[id] ?? 0) >= n);
const total = (v: Counts): number => Object.values(v).reduce((n, x) => n + x, 0);
const both = (a: Counts, b: Counts): Counts => {
  const out = { ...a };
  for (const [id, n] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, n);
  return out;
};
const nameOf = (v: Version): string => sha(JSON.stringify([v.tree, Object.entries(v.v).sort(([a], [b]) => (a < b ? -1 : 1))])).slice(0, 40);

const counts = (v: unknown): Counts | undefined =>
  isObject(v) && Object.entries(v).every(([id, n]) => COMPUTER_ID.test(id) && Number.isSafeInteger(n) && (n as number) >= 0) ? (v as Counts) : undefined;

/** Another computer's file is only text until it is checked: names in it become paths. */
export function parseHead(text: string, id: string): Head | undefined {
  try {
    const d = JSON.parse(text) as unknown;
    if (!isObject(d) || d.format !== FORMAT || d.computer !== id || typeof d.name !== "string" || typeof d.at !== "number" || !isObject(d.keys)) return undefined;
    for (const [key, v] of Object.entries(d.keys)) {
      if ((key !== GLOBAL_KEY && !validKey(key)) || !isObject(v) || !counts(v.v) || !HASH.test(String(v.tree)) || !HASH.test(String(v.pack))) return undefined;
      if (!Array.isArray(v.big) || !v.big.every((h) => HASH.test(String(h)))) return undefined;
    }
    return d as unknown as Head;
  } catch {
    return undefined;
  }
}

const safePath = (rel: string): boolean => rel.length < 400 && !/[\\:\0]/.test(rel) && rel.split("/").every((p) => p !== "" && p !== "." && p !== ".." && !/[. ]$/.test(p));

function parsePack(data: Buffer): Pack | undefined {
  try {
    const d = JSON.parse(gunzipSync(data, { maxOutputLength: MAX_PACK }).toString("utf8")) as unknown;
    if (!isObject(d)) return undefined;
    for (const [rel, e] of Object.entries(d)) {
      if (!safePath(rel) || !isObject(e) || !HASH.test(String(e.h)) || typeof e.at !== "number" || !COMPUTER_ID.test(String(e.by)) || !counts(e.who)) return undefined;
    }
    return d as unknown as Pack;
  } catch {
    return undefined;
  }
}

const isDir = (dir: string): boolean => statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

/** Whether a folder is a plans folder already. */
export function isPlansFolder(dir: string): boolean {
  try {
    return (JSON.parse(readFileSync(join(dir, MARKER), "utf8")) as { app?: unknown }).app === "progressor";
  } catch {
    return false;
  }
}

/** Makes the plans folder in the folder that was picked, or finds the one that is there; says where it is. */
export function openPlansFolder(picked: string): { folder: string; created: boolean } {
  for (const dir of [picked, join(picked, FOLDER_NAME)]) if (isPlansFolder(dir)) return { folder: dir, created: false };
  const folder = basename(picked) === FOLDER_NAME ? picked : join(picked, FOLDER_NAME);
  if (!isDir(basename(picked) === FOLDER_NAME ? dirname(picked) : picked)) throw new Error(`There is no folder ${picked} on this computer.`);
  mkdirSync(folder, { recursive: true });
  // a plans folder whose marker is still on its way must not get a second one with other contents: it is always the same
  writeFileSync(join(folder, MARKER), `${JSON.stringify({ app: "progressor", format: FORMAT, about: "Progressor keeps your plans the same on your computers through this folder. Don't change the files in it." })}\n`);
  return { folder, created: true };
}

/** The computers in a plans folder, by ID, with when each last wrote there. */
export function folderComputers(folder: string): { id: string; name: string; at: number }[] {
  try {
    return readdirSync(join(folder, "computers"))
      .filter((id) => COMPUTER_ID.test(id))
      .flatMap((id) => {
        try {
          const head = parseHead(readFileSync(join(folder, "computers", id, "head.json"), "utf8"), id);
          return head ? [{ id, name: head.name, at: head.at }] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

/** Something that changes whenever another computer's plans arrive; cheap enough to ask every few seconds. */
export async function folderStamp(folder: string, me: string | undefined): Promise<string> {
  try {
    const ids = (await readdir(join(folder, "computers"))).filter((id) => COMPUTER_ID.test(id) && id !== me).sort();
    const stamps = await Promise.all(ids.map(async (id) => stat(join(folder, "computers", id, "head.json")).then((s) => `${id}:${s.mtimeMs}:${s.size}`, () => id)));
    return stamps.join("|");
  } catch {
    return "";
  }
}

export interface FolderOptions {
  /** The shared folder. */
  folder: string;
  /** This computer's working folder. */
  dir: string;
  settingsFile: string;
  /** What this computer is called. */
  name: string;
  now: () => number;
  /** The clone of the plans repo this computer synced with before: plans only it has are taken along the first time. */
  before?: string;
}

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
};

/** Every file under a folder, as paths with slashes. */
function filesIn(dir: string, sub = ""): string[] {
  let entries;
  try {
    entries = readdirSync(join(dir, sub), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => (e.isDirectory() ? filesIn(dir, `${sub}${e.name}/`) : e.isFile() ? [`${sub}${e.name}`] : []));
}

/** Whether a file in a project's working folder belongs to its plan, not to a project whose key goes on from this one. */
const SUBFOLDERS = ["goals/", "archive/", "handoffs/", "reports/", "talk/", "pictures/", "attachments/"];
const belongs = (rel: string): boolean => !rel.endsWith(".tmp") && (!rel.includes("/") || SUBFOLDERS.some((d) => rel.startsWith(d)));

export function folderStore(o: FolderOptions): Store {
  const own = join(o.dir, ".store");
  const packs = join(own, "packs");
  const bigs = join(own, "big");
  const ownFile = join(own, "own.json");
  const versionsFile = join(own, "versions.json");
  const lateFile = join(own, "late.json");
  const shownFile = join(own, "shown.json");
  const keyDir = (key: string) => join(o.dir, ...key.split("/"));
  const computerDir = (id: string) => join(o.folder, "computers", id);

  let me = "";
  let mine: Head;
  /** What the shared folder holds for this computer, to see whether it has to be written. */
  let inFolder: string | undefined;
  const others = new Map<string, Head>();
  let versions: Record<string, Version[]> = {};
  let shown: Record<string, string> = {};
  /** By key, the version merged this round, and the pack behind it. */
  const their = new Map<string, Version>();
  const loaded = new Map<string, Pack>();
  /** Plans on their way: named by a computer's head, but not here yet. */
  let arriving = 0;
  /** Since when something has been on its way, by the last rounds. */
  let since: number | undefined;
  let waiting = false;
  let seeds: string[] = [];
  let done: string[] = [];

  const find = (key: string, version: string): Version | undefined => [...(versions[key] ?? []), mine.keys[key], their.get(key)].find((v): v is Version => !!v && nameOf(v) === version);
  const remember = (key: string, v: Version): void => {
    const list = (versions[key] ??= []);
    if (!list.some((x) => nameOf(x) === nameOf(v))) list.push(v);
  };

  /** A file from this computer's own store, else from another's folder, checked against its name; undefined while it is on its way. */
  async function get(kind: "packs" | "big", hash: string, from: string[]): Promise<Buffer | undefined> {
    const local = join(kind === "packs" ? packs : bigs, hash);
    try {
      const data = readFileSync(local);
      if (sha(data) === hash) return data;
    } catch {
      // not here yet
    }
    for (const id of from) {
      try {
        // not the blocking read: a cloud app may only fetch the file now
        const data = await readFile(join(computerDir(id), kind, hash), { signal: AbortSignal.timeout(READ_MS) });
        if (sha(data) !== hash) continue;
        writeWhole(local, data);
        return data;
      } catch {
        // not arrived
      }
    }
    return undefined;
  }

  const everyone = () => [me, ...others.keys()];
  async function load(v: Version): Promise<Pack | undefined> {
    const had = loaded.get(v.pack);
    if (had) return had;
    const data = await get("packs", v.pack, everyone());
    const pack = data && parsePack(data);
    if (!pack) return undefined;
    for (const h of v.big) if (!(await get("big", h, everyone()))) return undefined;
    loaded.set(v.pack, pack);
    return pack;
  }
  /** One file's record in the version merged this round. */
  const entry = async (key: string, rel: string): Promise<Entry | undefined> => (their.has(key) ? (await load(their.get(key)!))?.[rel] : undefined);
  const bytes = (e: Entry): Buffer => (e.t !== undefined ? Buffer.from(e.t, "utf8") : e.b !== undefined ? Buffer.from(e.b, "base64") : readFileSync(join(bigs, e.h)));

  /** Makes a key's working folder hold exactly this version. */
  async function put(key: string, v: Version | undefined): Promise<void> {
    const pack = v ? await load(v) : {};
    if (!pack) throw new Error(`a saved version of ${key} could not be read.`);
    const dir = keyDir(key);
    const have = filesIn(dir).filter((rel) => (key === GLOBAL_KEY ? rel === "global.json" : belongs(rel)));
    for (const rel of have) if (!pack[rel]) rmSync(join(dir, ...rel.split("/")), { force: true });
    for (const [rel, e] of Object.entries(pack)) {
      const file = join(dir, ...rel.split("/"));
      const data = bytes(e);
      if (!existsSync(file) || !readFileSync(file).equals(data)) writeWhole(file, data);
    }
    if (v) shown[key] = nameOf(v);
    else delete shown[key];
  }

  /** This computer's head: from the folder, or from its own store when the folder's is gone or older. */
  async function readOwn(): Promise<void> {
    me = computerId(o.settingsFile);
    const known = readFileSyncOr(ownFile);
    const text = await readFile(join(computerDir(me), "head.json"), "utf8").catch(() => undefined);
    const local = known === undefined ? undefined : parseHead(known, me);
    const there = text === undefined ? undefined : parseHead(text, me);
    inFolder = there ? text : undefined;
    const empty: Head = { format: FORMAT, computer: me, name: o.name, at: 0, keys: {} };
    if (!local) {
      mine = there ?? empty;
      return;
    }
    mine = local;
    if (!there || text === known) return;
    // the folder went back to an older state (restored by the cloud app): what is known here is written again
    if (Object.entries(there.keys).every(([key, v]) => local.keys[key] && covers(local.keys[key].v, v.v))) return;
    // Another computer writes under this one's ID (a copied disk or settings folder): this one takes a new ID.
    me = newComputerId(o.settingsFile);
    others.set(there.computer, there);
    mine = { ...local, computer: me };
    inFolder = undefined;
  }

  async function readOthers(): Promise<void> {
    let ids: string[] = [];
    try {
      ids = (await readdir(join(o.folder, "computers"))).filter((id) => COMPUTER_ID.test(id) && id !== me);
    } catch {
      // no computer has written yet
    }
    for (const id of ids.sort()) {
      const text = await readFile(join(computerDir(id), "head.json"), { encoding: "utf8", signal: AbortSignal.timeout(READ_MS) }).catch(() => "");
      const head = parseHead(text, id);
      if (head) others.set(id, head);
      else if (!others.has(id)) arriving++;
    }
  }

  /** The version of a key to merge with: another computer's that holds something this one's doesn't, else this one's own. */
  async function choose(key: string): Promise<Version | undefined> {
    const have = mine.keys[key];
    const news = [...others.values()]
      .flatMap((h) => (h.keys[key] ? [{ h, v: h.keys[key] }] : []))
      .filter(({ v }) => !have || !covers(have.v, v.v))
      .sort((a, b) => total(b.v.v) - total(a.v.v) || (a.h.computer < b.h.computer ? -1 : 1));
    for (const { h, v } of news) {
      if (have && !covers(v.v, have.v) && v.tree !== have.tree && h.computer < me && Math.abs(o.now() - h.at) < TURN_MS) {
        waiting = true; // changed on both just now: that computer merges, and this one takes the result
        continue;
      }
      if (await load(v)) return v;
      arriving++;
    }
    return have;
  }

  /** The files of a key's working folder that make up its plan. */
  const planFiles = (key: string): string[] =>
    filesIn(keyDir(key)).filter((rel) => (key === GLOBAL_KEY ? rel === "global.json" : belongs(rel) && safePath(rel))).sort();
  const treeHash = (files: [string, string][]): string => sha(JSON.stringify(files));
  const treeOf = (key: string): string => treeHash(planFiles(key).map((rel) => [rel, sha(readFileSync(join(keyDir(key), ...rel.split("/"))))]));

  /** What a key's working folder holds, packed, with who changed what: from the versions it was made of. */
  function packUp(key: string, was: Pack[], at: number): { pack: Pack; tree: string; big: string[] } {
    const dir = keyDir(key);
    const pack: Pack = {};
    const big: string[] = [];
    for (const rel of planFiles(key)) {
      const data = readFileSync(join(dir, ...rel.split("/")));
      const h = sha(data);
      const known = was.flatMap((p) => (p[rel] ? [p[rel]] : []));
      const from = known.find((e) => e.h === h);
      const who = known.reduce((w, e) => both(w, e.who), {} as Counts);
      const text = data.toString("utf8");
      const isText = rel.endsWith(".md") || rel.endsWith(".json");
      const large = data.length > BIG || !isText;
      if (large) {
        big.push(h);
        if (!existsSync(join(bigs, h))) writeWhole(join(bigs, h), data);
      }
      pack[rel] = {
        h,
        ...(large ? {} : Buffer.from(text, "utf8").equals(data) ? { t: text } : { b: data.toString("base64") }),
        ...(from ? { at: from.at, by: from.by, who } : { at, by: me, who: { ...who, [me]: at } }),
      };
    }
    return { pack, tree: treeHash(Object.entries(pack).map(([rel, e]) => [rel, e.h])), big: [...new Set(big)] };
  }

  /** Messages and pictures this computer doesn't sync are still passed on, from both versions. */
  function carry(key: string, theirs: Pack, ours: Pack): void {
    for (const [rel, e] of Object.entries(ours)) {
      if (!/^(talk|pictures|attachments)\//.test(rel) || (theirs[rel] && theirs[rel].at >= e.at)) continue;
      writeWhole(join(keyDir(key), ...rel.split("/")), bytes(e));
    }
  }

  /** Forgets versions nothing will be compared with any more, and the packs only they used. */
  function prune(): void {
    const used = new Set<string>();
    const keep = (v: Version) => {
      used.add(v.pack);
      for (const h of v.big) used.add(h);
    };
    for (const [key, list] of Object.entries(versions)) {
      const kept = new Set(list.slice(-KEEP_VERSIONS));
      // for a computer that has been off for long: the last version it had, too
      for (const head of others.values()) {
        const at = head.keys[key];
        const best = at && list.filter((v) => covers(at.v, v.v)).sort((a, b) => total(b.v) - total(a.v))[0];
        if (best) kept.add(best);
      }
      versions[key] = list.filter((v) => kept.has(v));
      versions[key].forEach(keep);
    }
    Object.values(mine.keys).forEach(keep);
    for (const head of others.values()) Object.values(head.keys).forEach(keep);
    for (const dir of [packs, bigs]) for (const f of filesIn(dir)) if (!used.has(f)) rmSync(join(dir, f), { force: true });
  }

  const store: Store = {
    dir: o.dir,
    synced: join(own, "synced.json"),
    offline: false,
    async open() {
      const marker = await readFile(join(o.folder, MARKER), "utf8").catch(() => undefined);
      if (marker === undefined)
        throw new SyncStop(`Your plans folder isn't there: ${o.folder}. If it is on a drive or in a cloud app, connect or open that; or choose the folder again in Settings › Connections › Sync. Your plans here are fine.`);
      mkdirSync(packs, { recursive: true });
      mkdirSync(bigs, { recursive: true });
      const first = !existsSync(ownFile);
      versions = readJson<Record<string, Version[]>>(versionsFile) ?? {};
      shown = readJson<Record<string, string>>(shownFile) ?? {};
      rmSync(shownFile, { force: true }); // written again once the round is through: a stopped one starts afresh
      await readOwn();
      await readOthers();
      for (const key of new Set([...Object.keys(mine.keys), ...[...others.values()].flatMap((h) => Object.keys(h.keys))])) {
        const v = await choose(key);
        if (!v) continue;
        their.set(key, v);
        await breathe();
        if (shown[key] !== nameOf(v)) await put(key, v);
      }
      // who syncs here, and how clashes are settled, as run.ts and Settings read them (computers.ts)
      const names = join(keyDir(GLOBAL_KEY), "computers");
      for (const f of filesIn(names)) if (!others.has(f.replace(/\.json$/, ""))) rmSync(join(names, f), { force: true });
      for (const h of others.values()) writeWhole(join(names, `${h.computer}.json`), Buffer.from(`${JSON.stringify({ name: h.name })}\n`));
      for (const h of [mine, ...others.values()]) {
        if (!h.choice) continue;
        const file = join(keyDir(GLOBAL_KEY), "clashes.json");
        const now = readRepoChoice(o.dir, o.now());
        const before = existsSync(file) ? readFileSync(file) : undefined;
        writeWhole(file, Buffer.from(`${JSON.stringify(h.choice)}\n`));
        const given = readRepoChoice(o.dir, o.now());
        // checked by reading it the usual way; the later choice stays
        if (!given || (now && Date.parse(now.at) >= Date.parse(given.at))) before ? writeWhole(file, before) : rmSync(file, { force: true });
      }
      if (first && o.before && existsSync(join(o.before, ".git")))
        seeds = filesIn(o.before)
          .filter((f) => f.endsWith(`/${ROADMAP_FILE}`) && !f.startsWith(".git/"))
          .map((f) => f.slice(0, -ROADMAP_FILE.length - 1))
          .filter((key) => validKey(key) && !their.has(key) && !existsSync(join(o.before!, ...key.split("/"), "moved.json")));
      since = arriving ? (readJson<{ since: number }>(lateFile)?.since ?? o.now()) : undefined;
      if (since === undefined) rmSync(lateFile, { force: true });
      else writeWhole(lateFile, Buffer.from(JSON.stringify({ since })));
      // a cloud app needs its time: only said once it takes long
      if (since !== undefined && o.now() - since >= LATE_MS) store.problem = "Some plans from another computer are still arriving in your plans folder. If this stays, check that your cloud app is running and up to date on both computers.";
    },
    plans: async () => [...their.keys()].filter((key) => key !== GLOBAL_KEY && existsSync(join(keyDir(key), ROADMAP_FILE))),
    theirs: (key) => (their.has(key) ? nameOf(their.get(key)!) : undefined),
    async base(key, version) {
      const at = their.get(key);
      const last = version ? find(key, version) : undefined;
      if (!at || !last) return undefined;
      const fit = [last, ...(versions[key] ?? []).filter((v) => covers(last.v, v.v)).sort((a, b) => total(b.v) - total(a.v))].filter((v) => covers(at.v, v.v));
      for (const v of fit) if (await load(v)) return nameOf(v);
      return undefined;
    },
    async show(version, keys) {
      for (const key of keys) {
        const v = find(key, version);
        if (v) await put(key, v);
      }
    },
    async back() {
      for (const [key, v] of their) if (shown[key] !== nameOf(v)) await put(key, v);
    },
    time: async (key, rel) => (await entry(key, rel))?.at,
    async changedBy(key, rel, since, computer) {
      const when = (await entry(key, rel))?.who[computer];
      if (!when) return false;
      const from = since ? find(key, since) : undefined;
      return when > ((from && (await load(from))?.[rel]?.who[computer]) || 0);
    },
    last: async (key, rel) => (await entry(key, rel))?.by,
    async save(keys, { talk }) {
      const at = o.now();
      let changed = false;
      const here = new Set(keys);
      for (const key of seeds.filter((k) => !here.has(k))) {
        for (const rel of filesIn(join(o.before!, ...key.split("/"))).filter(belongs)) writeWhole(join(keyDir(key), ...rel.split("/")), readFileSync(join(o.before!, ...key.split("/"), ...rel.split("/"))));
        here.add(key);
      }
      done = [...here];
      for (const key of here) {
        await breathe();
        const [theirs, ours] = [their.get(key), mine.keys[key]];
        if (ours && theirs === ours && treeOf(key) === ours.tree) {
          shown[key] = nameOf(ours);
          continue;
        }
        const [tp, op] = [theirs && (await load(theirs)), ours && (await load(ours))];
        if (!talk && tp && op && !covers(theirs!.v, ours!.v)) carry(key, tp, op);
        const { pack, tree, big } = packUp(key, [tp, op].filter((p): p is Pack => !!p), at);
        if (!Object.keys(pack).length && !theirs && !ours) continue;
        let next: Version;
        if (ours && tree === ours.tree && (!theirs || covers(ours.v, theirs.v))) next = ours;
        else if (theirs && tree === theirs.tree && (!ours || covers(theirs.v, ours.v))) next = theirs;
        else if (theirs && ours && theirs.tree === ours.tree && tree === ours.tree) next = { ...ours, v: both(ours.v, theirs.v) };
        else {
          const v = both(ours?.v ?? {}, theirs?.v ?? {});
          const data = gzipSync(Buffer.from(JSON.stringify(pack)));
          // past every count of this computer's that anyone has seen, also when its own store was lost
          const n = Math.max(v[me] ?? 0, ...[...others.values()].map((h) => h.keys[key]?.v[me] ?? 0));
          next = { v: { ...v, [me]: n + 1 }, tree, pack: sha(data), big };
          writeWhole(join(packs, next.pack), data);
        }
        remember(key, next);
        shown[key] = nameOf(next);
        if (!ours || nameOf(ours) !== nameOf(next)) changed = true;
        mine.keys[key] = next;
      }
      const choice = readRepoChoice(o.dir, at);
      if (mine.name !== o.name || JSON.stringify(mine.choice) !== JSON.stringify(choice)) changed = true;
      mine = { ...mine, computer: me, name: o.name, choice };
      if (changed || !mine.at) mine.at = at;
      return changed;
    },
    async send() {
      const text = JSON.stringify(mine);
      const dir = computerDir(me);
      try {
        const used = { packs: new Set<string>(), big: new Set<string>() };
        for (const v of Object.values(mine.keys)) {
          used.packs.add(v.pack);
          for (const h of v.big) used.big.add(h);
        }
        const before = inFolder === undefined ? undefined : parseHead(inFolder, me);
        for (const kind of ["packs", "big"] as const) {
          let have = new Set<string>();
          try {
            have = new Set(readdirSync(join(dir, kind)));
          } catch {
            // the first time
          }
          for (const h of used[kind]) if (!have.has(h)) writeWhole(join(dir, kind, h), readFileSync(join(kind === "packs" ? packs : bigs, h)));
        }
        if (text !== inFolder) {
          writeWhole(join(dir, "head.json"), Buffer.from(text));
          // the last version stays a while: another computer may be reading it now
          for (const v of Object.values(before?.keys ?? {})) {
            used.packs.add(v.pack);
            for (const h of v.big) used.big.add(h);
          }
          for (const kind of ["packs", "big"] as const) for (const f of filesIn(join(dir, kind))) if (HASH.test(f) && !used[kind].has(f)) rmSync(join(dir, kind, f), { force: true });
        }
      } catch (e) {
        return { pushed: false, again: false, pending: 1, problem: `Couldn't write to your plans folder (${(e as Error).message}). Progressor will try again shortly.` };
      }
      const pushed = text !== inFolder;
      writeWhole(ownFile, Buffer.from(text));
      prune();
      writeWhole(versionsFile, Buffer.from(JSON.stringify(versions)));
      writeWhole(shownFile, Buffer.from(JSON.stringify(shown)));
      inFolder = text;
      // more than one other computer had news: each is merged in turn
      let again = false;
      const [w, a] = [waiting, arriving];
      for (const key of done) {
        const v = await choose(key);
        if (v && v !== mine.keys[key]) again = true;
      }
      [waiting, arriving] = [w, a];
      return { pushed, again, pending: 0, problem: store.problem, ...(waiting || since !== undefined ? { waiting: true } : {}) };
    },
    mine: (key) => (mine.keys[key] ? nameOf(mine.keys[key]) : undefined),
  };
  return store;
}

function readFileSyncOr(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}
