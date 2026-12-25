// Makes the apps video's throwaway set-up from scratch: two made-up computers (Desk and Laptop), each with
// its own home folder, project list, settings (dashboard on the network turned on) and plans with a few
// days of history. Nothing of the Developer's is read or touched; it all lives in %TEMP%\progressor-demo.
//   npm run build && node scripts/media/apps-video/prepare.mjs
// Run it at the start of a build, never right after a take: the set-up stays until the video is approved.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DEMO, computer, repo } from "./demo.mjs";
import { cpSync, existsSync as exists2 } from "node:fs";

// The set-up is kept: made once, reused after that. --force makes it again from nothing; the finished set-up is also
// copied to videos/working-files/demo-pristine, which reset-demo.mjs puts back after a take has moved the plans on.
if (exists2(join(DEMO, ".ready")) && !process.argv.includes("--force")) {
  console.log(`Demo set-up already there in ${DEMO} (kept). Use --force to make it again, or reset-demo.mjs to put it back as it was.`);
  process.exit(0);
}
// a home folder of its own, so nothing reaches the Developer's ~/.progressor
process.env.USERPROFILE = process.env.HOME = join(DEMO, "prepare-home");
process.env.PROGRESSOR_REGISTRY = join(DEMO, "prepare-home", "projects.json");
const dist = (p) => import(pathToFileURL(join(repo, "dist", p)).href);
const { Project } = await dist("project.js");
const { registerProject } = await dist("dashboard/registry.js");
const { writeSettings } = await dist("settings.js");
const { addGlobalRule, globalFileFor } = await dist("globalRules.js");
const { ciCacheFile } = await dist("ci.js");
const { saveHandoff } = await dist("handoff.js");
const { writeFileSync: wf } = await import("node:fs");

// a demo dashboard still running from the last build is stopped first (only those: by their own pid files)
for (const name of ["desk", "laptop"]) {
  try {
    process.kill(Number(readFileSync(computer(name).pidFile, "utf8")));
  } catch {
    // not running
  }
}
await new Promise((r) => setTimeout(r, 500));
rmSync(DEMO, { recursive: true, force: true });

const day = 24 * 60 * 60_000;
let clock;
const later = (minutes) => (clock = new Date(clock.getTime() + minutes * 60_000));
const at = (daysAgo, hour, minute = 10) => {
  clock = new Date(Date.now() - daysAgo * day);
  clock.setHours(hour, minute, 0, 0);
};

/** git in a demo project, as a made-up author, dated by the demo clock (never the Developer's name). */
function git(root, ...args) {
  const when = (clock ?? new Date()).toISOString();
  return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "user.name=Demo", "-c", "user.email=demo@example.com", "-c", "init.defaultBranch=main", "-c", "core.autocrlf=false", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when },
  }).trim();
}

function project(c, folder) {
  const root = join(c.projectsDir, folder);
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q");
  writeFileSync(join(root, "README.md"), `# ${folder}\n`);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "Start");
  registerProject(root, c.registryFile);
  return new Project({ root, session: { id: `demo-${folder}`, pid: process.pid, host: c.id }, now: () => clock ?? new Date() });
}
const add = (p, title, outcome, tasks) => {
  const g = p.addGoal(title, tasks, { outcome });
  return { id: g.id, steps: p.plan(g.id).tasks };
};
let testsRun = 30;
/**
 * Works through a goal's Tasks as an AI would, each taking about its estimate: each Task ends with a
 * commit and a test run, recorded on it. Gives the commits (short hashes).
 */
function work(p, goal, steps) {
  p.claimGoal(goal);
  const commits = [];
  steps.forEach((t, i) => {
    p.startTask(t.id, goal);
    later(Math.round((t.estimate ?? 30) * (0.6 + ((i * 37) % 9) / 10)));
    const file = `notes/${goal}.md`;
    mkdirSync(join(p.root, "notes"), { recursive: true });
    appendFileSync(join(p.root, file), `- ${t.title}\n`);
    git(p.root, "add", "-A");
    git(p.root, "commit", "-q", "-m", t.title);
    const hash = git(p.root, "rev-parse", "--short=12", "HEAD");
    commits.push(hash);
    p.completeTask(t.id, [file], t.summary || undefined, goal);
    testsRun += 3 + (i % 3) * 2;
    p.recordEvidence(t.id, goal, { commits: [hash], tests: `${testsRun} passed` });
    later(10);
  });
  return commits;
}

/** Pull requests and their checks for some commits, as GitHub would have said (kept as fresh, so never asked). */
function pullRequest(c, p, commits, pr) {
  const file = ciCacheFile(c.registryFile, p.root);
  let cache = { commits: {}, branches: {} };
  try {
    cache = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // the first one
  }
  const entry = { at: Date.now() + 365 * day, prs: [{ ...pr, headSha: commits.at(-1), url: `https://github.com/example/${pr.repo}/pull/${pr.number}` }], checks: pr.checks };
  delete entry.prs[0].repo;
  for (const h of commits) cache.commits[h] = entry;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(cache));
}

function demoKey(id) {
  const file = join(tmpdir(), `progressor-demo-key-${id}.txt`);
  if (!existsSync(file)) writeFileSync(file, randomBytes(24).toString("hex"));
  return readFileSync(file, "utf8").trim();
}

function setUp(c) {
  mkdirSync(c.home, { recursive: true });
  mkdirSync(c.actDir, { recursive: true });
  // the same key on every run (made once on this computer, kept outside the set-up and the repo), so the
  // QR code on the emulator camera's poster stays valid between runs
  writeSettings(c.settingsFile, "network", { enabled: true, key: demoKey(c.id) });
  // no optional set-up hint on the project pages (it offers to change the demo folders)
  writeSettings(c.settingsFile, "features", { setupHint: false });
  addGlobalRule(globalFileFor(c.registryFile), "Explain every change in plain English", false);
}

// --- Desk: Recipe box and Garden planner ------------------------------------------------------------

const desk = computer("desk");
setUp(desk);
const recipes = project(desk, "recipe-box");
at(8, 9, 30);
recipes.addStandingInstruction("Ask me before adding a new dependency", true);
recipes.setContext("Recipe box is a small web app for saving recipes, planning meals and shopping for them.");
const signIn = add(recipes, "Sign in with Google", "People can sign in with their Google account and stay signed in.", [
  { title: "Google sign-in button", estimate: 45 },
  { title: "Keep people signed in", estimate: 60 },
  { title: "Tests for sign-in", estimate: 40 },
]);
const signCommits = work(recipes, signIn.id, signIn.steps);
recipes.completeGoal(signIn.id, { restorePoint: signCommits.at(-1) });
at(5, 10);
const favourites = add(recipes, "Save favourite recipes", "A heart on each recipe saves it, and Favourites lists them.", [
  { title: "Heart button on a recipe", estimate: 30, summary: "A heart on each recipe card saves it; tapping it again takes it out." },
  { title: "Favourites page", estimate: 60, summary: "A page that lists the saved recipes, newest first." },
]);
const favCommits = work(recipes, favourites.id, favourites.steps);
pullRequest(desk, recipes, favCommits, { repo: "recipe-box", number: 12, title: "Save favourite recipes", state: "merged", branch: "favourites", checks: "passed", createdAt: clock.toISOString(), mergedAt: later(20).toISOString() });
recipes.completeGoal(favourites.id);
at(0, 8, 20);
const meals = add(recipes, "Meal planner", "Plan the week's meals on a calendar and shop for all of them at once.", [
  { title: "Week view", estimate: 60, summary: "A calendar of the week with a slot for each meal." },
  { title: "Drag a recipe onto a day", estimate: 45, summary: "Recipes can be dragged onto a day and moved between days." },
  { title: "Shopping list for the week", estimate: 30, summary: "One list of everything the week's meals need, with amounts added up." },
  { title: "Print the shopping list", estimate: 15 },
]);
const mealCommits = work(recipes, meals.id, meals.steps.slice(0, 3));
pullRequest(desk, recipes, mealCommits, { repo: "recipe-box", number: 14, title: "Meal planner", state: "open", branch: "meal-planner", checks: "passed", createdAt: clock.toISOString() });
recipes.releaseGoal(meals.id);
const dark = add(recipes, "Dark mode", "The app follows the phone's dark setting, and every screen reads well in it.", [
  { title: "Colours for dark mode", estimate: 40 },
  { title: "Follow the phone's setting", estimate: 20 },
]);
// the one thing that truly needs the person: a question in the Inbox
recipes.claimGoal(dark.id);
recipes.askDeveloper("Dark mode: follow the phone's setting, or add a switch in the app?", ["Follow the phone", "A switch in the app", "Both"], { goal: dark.id });
recipes.releaseGoal(dark.id);

const garden = project(desk, "garden-planner");
at(6, 14);
garden.setContext("Garden planner: a map of the beds, what to sow when, and reminders to water.");
const beds = add(garden, "Draw the garden beds", "Beds can be drawn, named and moved on a map of the garden.", [
  { title: "Map with a grid", estimate: 40 },
  { title: "Draw and name a bed", estimate: 50 },
]);
work(garden, beds.id, beds.steps);
garden.completeGoal(beds.id);
at(1, 16);
const sow = add(garden, "Sowing calendar", "Each plant shows the weeks to sow it indoors and outdoors.", [
  { title: "Plant list with sowing weeks", estimate: 45 },
  { title: "Calendar view", estimate: 60 },
  { title: "Frost dates by region", estimate: 30 },
]);
work(garden, sow.id, sow.steps.slice(0, 1));
garden.startTask(sow.steps[1].id, sow.id);
later(25);
// drift made visible: the AI says why before it leaves the Task
garden.startDetour("Fix the crash when a bed has no name", "Found while testing the calendar: the app crashed on a bed with no name.", sow.id);
garden.releaseGoal(sow.id);

// more made-up projects, so Home has several at once
const extra = [
  ["budget-tracker", "Budget tracker: monthly budgets and where the money went.", 3, "Monthly budgets", "Each category has a monthly budget, and the app warns before it runs out.", ["Categories", "Budget per month", "Warning near the limit", "Charts"], 2],
  ["photo-gallery", "Photo gallery: albums, sharing and a slideshow.", 2, "Albums", "Photos can be grouped into albums and shared with a link.", ["Make an album", "Add photos to it", "Share by link"], 3],
  ["team-wiki", "Team wiki: pages anyone on the team can edit.", 4, "Page history", "Every page keeps its earlier versions, and any of them can be brought back.", ["Save each version", "Compare two versions", "Bring one back"], 1],
];
for (const [folder, context, daysAgo, title, outcome, tasks, done] of extra) {
  const p = project(desk, folder);
  at(daysAgo, 10);
  p.setContext(context);
  const g = add(p, title, outcome, tasks.map((t) => ({ title: t, estimate: 40 })));
  work(p, g.id, g.steps.slice(0, done));
  if (done === tasks.length) p.completeGoal(g.id);
  else p.releaseGoal(g.id);
}

// --- States the long video's script needs (all made-up, on Desk's recipe-box) --------------------------------
const LABELS = { alternatives: "Asked how the week should be laid out", "manual tests": "Added manual tests to Save favourite recipes", routine: "Made the weekly dependency check come back", release: "Planned release 0.2.0", dependencies: "Dark mode now waits on Meal planner", hotfix: "Added a hotfix: shopping list shows flour twice", milestones: "Added milestones", risks: "Added three risks", ideas: "Added ideas", handoff: "Wrote a handoff", import: "Left a tasks.md to import" };
const seed = (label, fn) => {
  try {
    later(41);
    return recipes.transaction(LABELS[label] ?? label, fn);
  } catch (e) {
    console.warn(`seed "${label}" skipped: ${e.message}`);
  }
};
at(0, 9, 5);
// Alternatives: a big choice with the AI's pick marked, on the (released) Meal planner
seed("alternatives", () => {
  recipes.claimGoal(meals.id);
  recipes.askAlternatives(
    "Meal planner: how should the week be laid out?",
    [
      { title: "A seven-day grid", about: "Every day in a column; best on a big screen." },
      { title: "One day at a time", about: "Swipe between days; best on a phone." },
      { title: "A list with day headings", about: "The simplest to build and to read aloud." },
    ],
    { recommended: 2, waitMinutes: 90, goal: meals.id },
  );
  recipes.sendMessage(meals.id, "Please keep it simple: most of us plan meals on the phone.");
  recipes.releaseGoal(meals.id);
});
// Manual tests: one the AI already tried, one that truly needs the Developer
seed("manual tests", () => {
  recipes.claimGoal(favourites.id);
  const a = recipes.addHandTest("Tap the heart on a recipe, reload the page, and check the recipe is still saved.", favourites.id);
  recipes.addHandTest("Open Favourites on a phone and check the list scrolls smoothly with 50 saved recipes.", favourites.id);
  recipes.markHandTest(favourites.id, a.id, "works", "Tried it in the browser: the heart stayed filled after a reload.", "AI");
  recipes.setHandTestNeedsDeveloper(favourites.id, "h2", true);
  recipes.releaseGoal(favourites.id);
});
// A recurring chore
seed("routine", () => {
  const chore = add(recipes, "Weekly dependency check", "Out-of-date packages are listed and the safe ones updated.", [
    { title: "List outdated packages", estimate: 15 },
    { title: "Update the safe ones", estimate: 30 },
  ]);
  work(recipes, chore.id, chore.steps);
  recipes.completeGoal(chore.id);
  recipes.repeatGoal(chore.id, "1w");
});
// A bundle for a release, a hand-off and ideas
seed("release", () => {
  const rel = add(recipes, "Release 0.2.0", "Version 0.2.0 is published with its notes.", [
    { title: "Write the release notes", estimate: 20 },
    { title: "Tag and publish", estimate: 15 },
  ]);
  recipes.setRelease(rel.id, "0.2.0", [signIn.id, favourites.id]);
  recipes.setForLaunch([rel.id, meals.id, dark.id], true);
  recipes.setCheck(signIn.id, ["Sign in with a Google account that has no photo."]);
});
seed("dependencies", () => {
  recipes.setWaitsOn(dark.id, [meals.id]);
  recipes.updateGoal(meals.id, { estimate: 240 });
  recipes.updateGoal(dark.id, { estimate: 120 });
});
seed("hotfix", () => {
  recipes.addHotfix("Customers say the shopping list shows flour twice when two meals use it.\nSteps: plan pancakes and bread for the same week, open the shopping list. Expected: flour once, amounts added.");
});
seed("milestones", () => {
  recipes.addMilestone({ title: "Version 1.0", why: "Sign-in, favourites and the meal planner, ready for everyone.", target: new Date(Date.now() + 21 * day).toISOString().slice(0, 10), goals: [meals.id, dark.id] });
  recipes.addMilestone({ title: "Try it with friends", why: "A first small group uses it for a week.", target: new Date(Date.now() + 7 * day).toISOString().slice(0, 10), goals: [signIn.id, favourites.id] });
});
seed("risks", () => {
  recipes.addRisk({ title: "Google changes its sign-in rules", likelihood: "low", impact: "high", mitigation: "Keep the sign-in code in one place and test it every week.", goals: [signIn.id] });
  recipes.addRisk({ title: "The shopping list adds amounts wrongly", likelihood: "medium", impact: "high", mitigation: "Tests for every unit (cups, grams, spoons) before launch.", goals: [meals.id] });
  recipes.addRisk({ title: "Photos make pages slow on phones", likelihood: "high", impact: "medium", mitigation: "Resize photos when they are uploaded." });
});
seed("ideas", () => {
  for (const w of ["Scan a recipe from a cookbook photo", "Share a week's plan with the family", "Suggest recipes from what is in the fridge"]) recipes.addWish(w);
});
seed("handoff", () => {
  saveHandoff(
    recipes,
    {
      title: "Where Recipe box stands",
      range: "Since the start of the project",
      commits: 11,
      text: "## Done\n- Sign in with Google, with people kept signed in.\n- Favourites: a heart on each recipe and a page that lists them.\n\n## In progress\n- Meal planner: the week view, dragging recipes onto a day and the shopping list are done; printing the list is next.\n\n## Waiting\n- Dark mode needs one answer: follow the phone's setting, or add a switch.\n\n## Next\n1. Finish the Meal planner.\n2. Fix the doubled flour in the shopping list (hotfix).\n3. Dark mode.",
    },
    5,
  );
});
// a plan to import, written by another tool (the Import page lists it)
seed("import", () => {
  wf(join(recipes.root, "tasks.md"), "# Tasks\n\n## Print stylesheet\n- [ ] Hide the menu when printing\n- [ ] Print recipes on one page\n- [ ] Print the shopping list in two columns\n\n## Offline mode\n- [ ] Save recipes on the phone\n- [ ] Sync changes when back online\n");
});
// Settings: webhooks, plan sync, prices and a monthly limit
writeSettings(desk.settingsFile, "webhooks", {
  enabled: true,
  hooks: [{ id: "a1b2c3d4", url: "https://hooks.example.com/services/T000/B000/progressor", secret: "0".repeat(48), events: { goalFinished: true, taskStarted: false, question: true, checkFailed: true, handTest: true } }],
});
writeSettings(desk.settingsFile, "cost", { inputPrice: 3, outputPrice: 15, monthlyLimit: 200 });
// a group to drag a project into
writeFileSync(join(desk.home, ".progressor", "project-layout.json"), JSON.stringify({ groups: [{ id: "g1", name: "Side projects" }], order: [], groupOf: {} }));
// the AI's own logs for AI usage and cost: a few weeks of replies in Claude Code's log format
seed("usage logs", () => {
  const logs = join(DEMO, "desk", "claude-logs");
  const names = { "recipe-box": 0.45, "garden-planner": 0.2, "budget-tracker": 0.15, "photo-gallery": 0.1, "team-wiki": 0.1 };
  for (const [name, share] of Object.entries(names)) {
    const cwd = join(desk.projectsDir, name);
    const dir = join(logs, cwd.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    const lines = [];
    for (let d = 28; d >= 0; d--) {
      const n = 1 + ((d * 7 + name.length) % 4);
      for (let k = 0; k < n; k++) {
        const t = new Date(Date.now() - d * day);
        t.setHours(9 + k * 3, 12, 0, 0);
        const model = (d + k) % 5 === 0 ? "claude-opus-4-5" : "claude-sonnet-4-5";
        const scale = share * (0.6 + ((d * 13 + k * 5) % 10) / 10);
        lines.push(
          JSON.stringify({ type: "assistant", timestamp: t.toISOString(), cwd, requestId: `r${name}${d}${k}`, message: { id: `m${name}${d}${k}`, model, usage: { input_tokens: Math.round(40000 * scale), output_tokens: Math.round(18000 * scale), cache_creation_input_tokens: Math.round(90000 * scale), cache_read_input_tokens: Math.round(700000 * scale) } } }),
        );
      }
    }
    writeFileSync(join(dir, `${name}.jsonl`), lines.join("\n") + "\n");
  }
});

// --- Laptop: Portfolio site --------------------------------------------------------------------------

const laptop = computer("laptop");
setUp(laptop);
const site = project(laptop, "portfolio-site");
at(7, 11);
site.setContext("A personal portfolio site: projects, a blog and a contact form.");
const contact = add(site, "Contact form", "Visitors can send a message, and it arrives by email.", [
  { title: "Form with checks", estimate: 40 },
  { title: "Send it by email", estimate: 45 },
  { title: "Thank-you page", estimate: 15 },
]);
work(site, contact.id, contact.steps);
site.completeGoal(contact.id);
at(0, 9);
const blog = add(site, "Blog section", "Posts written in Markdown show on the site, newest first.", [
  { title: "Read posts from Markdown", estimate: 45 },
  { title: "Post page", estimate: 40 },
  { title: "List of posts", estimate: 30 },
  { title: "RSS feed", estimate: 30 },
]);
work(site, blog.id, blog.steps.slice(0, 2));
site.releaseGoal(blog.id);

console.log(`Demo set-up ready in ${DEMO}: Desk (port ${desk.port}) and Laptop (port ${laptop.port}).`);
writeFileSync(join(DEMO, ".ready"), new Date().toISOString());
const pristine = join(DEMO, "..", "demo-pristine");
rmSync(pristine, { recursive: true, force: true });
cpSync(DEMO, pristine, { recursive: true });
console.log(`A copy to restore from is in ${pristine}.`);
