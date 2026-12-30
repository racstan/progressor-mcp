// `progressor-mcp sync <connect | now | off | status | link | unlink>`: plan sync from the command line,
// so the Developer's AI can turn it on with one command on each computer (see sync/connect.ts).
import { hostname } from "node:os";
import { resolve } from "node:path";
import { defaultRegistryFile, registerProject } from "./dashboard/registry.js";
import { allProjects } from "./dashboard/workspace.js";
import { defaultSettingsFile, readSettings, writeSettings } from "./settings.js";
import { cloudFolders } from "./sync/clouds.js";
import { connectFolder, connectSync, defaultPlansDir, syncOff, syncSettings } from "./sync/connect.js";
import { type SyncState, readSyncState, syncOnce, syncStateFileFor, workDir } from "./sync/run.js";
import { addChosen, isChosen, removeChosen } from "./sync/choice.js";
import { projectFolders } from "./sync/find.js";
import { defaultLinksFile, linkProject, syncKey, unlinkProject } from "./sync/identity.js";
import { shortId, usable, useOther } from "./sync/clashes.js";
import { type ClashWay, computerId, readComputers } from "./sync/computers.js";
import { globalFileFor } from "./globalRules.js";

const USAGE = `Usage: progressor-mcp sync <folder [path] | connect [owner/repo | URL] [--only-this] | now | off | status | add | remove | all | link <key> | unlink |
                             clashes [newest|main|both] | use <id>>

Keeps every project's plan the same on each of your computers, through a folder that Dropbox,
OneDrive, MEGA, Syncthing or the like keeps on all of them, or through a private GitHub repo.
  folder [path]   turn sync on through that folder (the cloud app's own folder will do); run it
                  once on each computer. With no path, uses the one that already holds your
                  plans, else lists the folders found. Moves over from GitHub too.
                  Add --only-this to sync just the project in this folder
  connect [repo]  turn sync on through GitHub. With no repo, finds or makes your private
                  progressor-plans repo with the GitHub CLI (gh); run it once on each computer.
                  Add --only-this to sync just the project in this folder
  now             sync once right now (it also runs by itself while Progressor is open)
  off             turn sync off on this computer (your plans stay where they are)
  status          say whether sync is on, with which repo, which projects sync, and which
                  plan this folder is
  add             sync this folder's project (from "every project", only this one)
  remove          stop syncing this folder's project
  all             sync every project again (clears the choice)
  link <key>      sync this folder with the plan named <key> (such as github.com/owner/repo),
                  for a project whose git address differs between computers
  unlink          forget this folder's link
  clashes         list the times two computers changed the same thing, and how that is settled
  clashes newest  the newer change wins (the default)
  clashes main    this computer's change wins: it becomes the main computer
  clashes both    keep both, the other one as a second item
  use <id>        bring back the version that lost a clash (and the same again to swap back)`;

/** How clashes are settled, in words. */
function wayText(way: ClashWay, main: string, settingsFile: string): string {
  if (way === "both") return "both are kept";
  if (way !== "main") return "the newest change wins";
  const name = main === computerId(settingsFile) ? "this computer" : (readComputers(workDir(defaultPlansDir(defaultRegistryFile()), readSettings(settingsFile).sync.folder)).get(main) ?? "another computer");
  return `the main computer wins (${name})`;
}

function listClashes(settingsFile: string): void {
  const { clash, main } = readSettings(settingsFile).sync;
  console.log(`When two computers change the same thing, ${wayText(clash, main, settingsFile)} (on all your computers).`);
  const all = [...readSyncState(syncStateFileFor(settingsFile)).conflicts].reverse();
  if (!all.length) console.log("No clashes so far.");
  all.forEach((c, i) => {
    const what = `${c.project} ${c.file}${c.id ? ` ${c.id}` : ""}`;
    const state = c.note ?? (c.copied ? "both are in the plan" : usable(c) ? `other version: ${c.lost.split("\n")[0]}` : "nothing to bring back");
    console.log(`  ${i + 1}. ${shortId(c)} ${what}, ${c.at}: ${state}`);
  });
}

/** What does not sync, and why, in lines to print. */
function leftOut(state: SyncState): string[] {
  const out: string[] = [];
  if (state.skipped.length) out.push("Not syncing:", ...state.skipped.map((s, i) => `  ${i + 1}. ${s.root}: ${s.why}`));
  if (state.elsewhere.length) out.push("On your other computers, with no project folder on this one:", ...state.elsewhere.map((k, i) => `  ${i + 1}. ${k}`));
  return out;
}

export async function runSyncCommand(args: string[], cwd = process.cwd(), settingsFile = defaultSettingsFile()): Promise<number> {
  const onlyThis = args.includes("--only-this");
  const [what, arg] = args.filter((a) => a !== "--only-this");
  const chosenNow = () => readSettings(settingsFile).sync.projects;
  const save = (projects: string[]) => void writeSettings(settingsFile, "sync", { projects });
  try {
    if (what === "connect") {
      // the choice is saved before sync is turned on, so no round can sync every project in between
      if (onlyThis) save([syncKey(cwd)]);
      const c = await connectSync(arg);
      if (onlyThis) console.log(`Only this project (${syncKey(cwd)}) will sync. Use "sync add" in other projects to add them, or "sync all" for every project.`);
      console.log(`${c.created ? "Made your private plans repo and connected" : "Connected"} this computer to ${c.repo}. Sync is on.`);
      console.log("Plans sync while Progressor or its background dashboard runs. Run the same command on your other computers.");
      return 0;
    }
    if (what === "folder") {
      const found = cloudFolders();
      const used = found.filter((f) => f.used);
      const path = arg ?? (used.length === 1 ? used[0]!.path : undefined);
      if (!path) {
        console.log(found.length ? "Which folder? Run this again with one of these, or with another folder your computers share:" : "No Dropbox, OneDrive, MEGA or similar folder was found. Give the folder: progressor-mcp sync folder <path>");
        found.forEach((f, i) => console.log(`  ${i + 1}. ${f.name}${f.used ? " (holds your plans)" : ""}: progressor-mcp sync folder "${f.path}"`));
        return 1;
      }
      if (onlyThis) save([syncKey(cwd)]);
      const c = connectFolder(/^(~|[A-Za-z]:|[\\/])/.test(path) ? path : resolve(cwd, path), { settingsFile });
      console.log(`${c.created ? "Made" : "Found"} your plans folder: ${c.folder}. Sync is on.`);
      if (c.computers.length) console.log(`Already syncing there: ${c.computers.join(", ")}.`);
      if (onlyThis) console.log(`Only this project (${syncKey(cwd)}) will sync.`);
      console.log("Run the same command on your other computers, with that computer's copy of the folder.");
      return runSyncCommand(["now"], cwd, settingsFile);
    }
    if (what === "now") {
      const registry = defaultRegistryFile();
      const found: string[] = [];
      const r = await syncOnce({
        settingsFile,
        plansDir: defaultPlansDir(registry),
        projects: allProjects(registry).map((p) => p.root),
        host: hostname(),
        find: () => projectFolders(registry),
        onFound: (root) => {
          registerProject(root, registry);
          found.push(root);
        },
      });
      const state = readSyncState(syncStateFileFor(settingsFile));
      const { clash, main } = readSettings(settingsFile).sync;
      const kept = r.conflicts ? ` ${r.conflicts} clash${r.conflicts === 1 ? "" : "es"} settled: ${wayText(clash, main, settingsFile)}. See "sync clashes".` : "";
      if (r.ok) console.log(`Synced${r.changed ? "" : ": nothing new"}.${kept}`);
      if (found.length) console.log(`Plans brought in for: ${found.join(", ")}.`);
      if (!r.ok) console.log(`${r.problem ?? "Sync did not finish."}${state.pending ? ` (${state.pending} change${state.pending === 1 ? "" : "s"} waiting)` : ""}`);
      for (const line of leftOut(state)) console.log(line);
      return r.ok || r.offline ? 0 : 1;
    }
    if (what === "off") {
      syncOff();
      console.log("Sync is off on this computer. Your plans stay in each project's .progressor folder.");
      return 0;
    }
    if (what === "status") {
      const s = syncSettings(settingsFile);
      console.log(s.enabled ? `Sync is on, through ${s.folder ? `the folder ${s.folder}` : s.repo}.` : "Sync is off on this computer. Turn it on with: progressor-mcp sync folder");
      console.log(`When two computers change the same thing, ${wayText(s.clash, s.main, settingsFile)}.`);
      const key = syncKey(cwd);
      if (s.projects.length === 0) console.log("Which projects sync: every project.");
      else console.log(`Which projects sync: only the ones chosen (${s.projects.join(", ")}).`);
      console.log(`This folder's plan: ${key}${isChosen(s.projects, key) ? "" : " (this folder is not chosen, so it does not sync; run: progressor-mcp sync add)"}`);
      const state = readSyncState(syncStateFileFor(settingsFile));
      if (s.enabled && state.problem) console.log(state.problem);
      if (s.enabled) for (const line of leftOut(state)) console.log(line);
      return 0;
    }
    if (what === "clashes") {
      if (arg === undefined) listClashes(settingsFile);
      else if (arg === "newest" || arg === "main" || arg === "both") {
        const main = arg === "main" ? computerId(settingsFile) : "";
        writeSettings(settingsFile, "sync", { clash: arg, ...(main ? { main } : {}) });
        console.log(`From now on, when two computers change the same thing, ${wayText(arg, main, settingsFile)}. This reaches your other computers with the next sync.`);
      } else {
        console.error(USAGE);
        return 1;
      }
      return 0;
    }
    if (what === "use" && arg) {
      const registry = defaultRegistryFile();
      // the folder asked from counts too, whether or not the dashboard knows it
      const used = useOther(arg, {
        stateFile: syncStateFileFor(settingsFile),
        settingsFile,
        globalFile: globalFileFor(registry),
        linksFile: defaultLinksFile(registry),
        projects: [...new Set([...allProjects(registry).map((p) => p.root), cwd])],
      });
      console.log(`Done: the other version is in ${used.project} ${used.file}${used.id ? ` ${used.id}` : ""} now. It reaches your other computers with the next sync.`);
      if (usable(used)) console.log(`To swap back: progressor-mcp sync use ${shortId(used)}`);
      return 0;
    }
    if (what === "add") {
      const key = syncKey(cwd);
      save(addChosen(chosenNow(), key));
      console.log(`This project (${key}) now syncs. Only the projects you have added sync; run "sync all" to sync every project again.`);
      return 0;
    }
    if (what === "remove") {
      const key = syncKey(cwd);
      const list = chosenNow();
      if (list.length === 0) {
        console.log(`Right now every project syncs, so there is no choice to remove this one from. To sync only some projects, run "progressor-mcp sync add" in each project you want to sync.`);
        return 0;
      }
      if (!list.includes(key)) {
        console.log("This project wasn't chosen, so it already doesn't sync.");
        return 0;
      }
      if (list.length === 1) {
        console.log(`This is the only chosen project; taking it out would make every project sync. To stop syncing everything run "progressor-mcp sync off"; to sync every project run "progressor-mcp sync all".`);
        return 0;
      }
      save(removeChosen(list, key));
      console.log(`This project (${key}) no longer syncs. What was shared of its plan stays as it is.`);
      return 0;
    }
    if (what === "all") {
      save([]);
      console.log("Every project syncs now.");
      return 0;
    }
    if (what === "link" && arg) {
      console.log(`This folder now syncs with the plan ${linkProject(cwd, arg)}.`);
      return 0;
    }
    if (what === "unlink") {
      console.log(unlinkProject(cwd) ? `Link removed; this folder's plan is ${syncKey(cwd)}.` : "This folder had no link.");
      return 0;
    }
    console.error(USAGE);
    return what === undefined || what === "help" || what === "--help" ? 0 : 1;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}
