import { describe, expect, it } from "vitest";
import { CHECKS_WHY, olderLine, RISK_WHY, inboxParts, NEEDS_BOX_DEFAULT, NEEDS_BOX_PX, homeSections, isNeedsBox, projectInitials, sidebarFacts, HOME_PARTS, hiddenParts, showPart, needsWords, progressWords, projectFacts, sidebarSections, triesBacklog, untriedAcross, upcomingMilestones, weekProgress, workingWords } from "../src/ui/home.js";

const g = (id: string, status: string, extra: Partial<{ oldestUntried: string; done: number; total: number; waitingOnYou: boolean; openQuestions: number; untriedTests: number; waitingSteps: number; updatedAt: number }> = {}) => ({
  id,
  title: id.toUpperCase(),
  status,
  done: 0,
  total: 4,
  waitingOnYou: false,
  openQuestions: 0,
  untriedTests: 0,
  waitingSteps: 0,
  ...extra,
});

describe("untried things across goals", () => {
  it("adds them up with the oldest, leaving out goals with none", () => {
    const goals = [g("a", "active", { untriedTests: 2, oldestUntried: "2026-11-05T00:00:00Z" }), g("b", "active"), g("c", "active", { untriedTests: 1, oldestUntried: "2026-11-02T00:00:00Z" })];
    expect(untriedAcross(goals)).toEqual({ count: 3, goals: 2, oldestAt: "2026-11-02T00:00:00Z" });
    expect(untriedAcross([g("b", "active")])).toEqual({ count: 0, goals: 0 });
  });
});

describe("why a goal needs you", () => {
  it("says it in a few plain words, the most pressing first", () => {
    expect(needsWords({ openQuestions: 1, untriedTests: 2, waitingSteps: 1 })).toBe("A question for you · 1 task to check · 2 manual tests");
    expect(needsWords({ openQuestions: 2, untriedTests: 0, waitingSteps: 0 })).toBe("2 questions for you");
    expect(needsWords({ openQuestions: 0, untriedTests: 1, waitingSteps: 3 })).toBe("3 tasks to check · 1 manual test");
    expect(needsWords({ openQuestions: 0, untriedTests: 0, waitingSteps: 0 })).toBe("");
  });

  it("says how far along a goal is", () => {
    expect(progressWords({ done: 3, total: 7 })).toBe("3 of 7 tasks");
    expect(progressWords({ done: 0, total: 0 })).toBe("No tasks yet");
    expect(progressWords({ done: 1, total: 1 })).toBe("1 of 1 task");
  });
});

describe("the home page", () => {
  const overview = [
    { id: "a", name: "Shop", root: "/a", goals: [g("pay", "active", { waitingOnYou: true, openQuestions: 1, updatedAt: 5 }), g("cart", "active", { done: 2, updatedAt: 9 }), g("old", "done"), g("later", "planned")] },
    { id: "b", name: "Blog", root: "/b", goals: [g("post", "paused", { waitingOnYou: true, untriedTests: 2, updatedAt: 7 }), g("seo", "paused", { done: 1, updatedAt: 1 })] },
    { id: "c", name: "Empty", root: "/c", goals: [] },
  ];

  it("puts what needs you first, then what is being worked on, then every project", () => {
    const s = homeSections(overview);
    expect(s.needsYou.map((x) => [x.project.name, x.goal.id, x.why])).toEqual([
      ["Shop", "pay", "A question for you"],
      ["Blog", "post", "2 manual tests"],
    ]);
    expect(s.inProgress.map((x) => x.goal.id)).toEqual(["cart"]);
    expect(s.projects.map((p) => [p.name, p.open, p.finished])).toEqual([
      ["Shop", 3, 1],
      ["Blog", 2, 0],
      ["Empty", 0, 0],
    ]);
  });

  it("counts it all for the line at the top", () => {
    expect(homeSections(overview).summary).toBe("1 question for you · 2 manual tests · 1 in progress · 3 projects");
    expect(homeSections([]).summary).toBe("No projects yet");
  });

  it("lists what needs you in each project's plan order, which the AI sets, not by the latest change", () => {
    const s = homeSections([
      { id: "a", name: "Shop", root: "/a", goals: [g("first", "active", { waitingOnYou: true, untriedTests: 1, updatedAt: 1 }), g("second", "active", { waitingOnYou: true, untriedTests: 1, updatedAt: 9 })] },
      { id: "b", name: "Blog", root: "/b", goals: [g("third", "active", { waitingOnYou: true, openQuestions: 1, updatedAt: 5 })] },
    ]);
    expect(s.needsYou.map((x) => x.goal.id)).toEqual(["first", "second", "third"]);
  });
});

describe("serious risks in Inbox", () => {
  const risk = (id: string) => ({ id, title: `Risk ${id}` });
  const projects = [
    { id: "a", name: "Shop", root: "/a", goals: [], seriousRisks: [risk("r1"), risk("r2")] },
    { id: "b", name: "Blog", root: "/b", goals: [g("post", "active", { waitingOnYou: true, openQuestions: 1 })] },
    { id: "c", name: "Old", root: "/c", goals: [] },
  ];

  it("lists each project's serious risks apart from its goals, in plain words", () => {
    const s = homeSections(projects);
    expect(s.seriousRisks.map((x) => [x.project.name, x.risk.id])).toEqual([["Shop", "r1"], ["Shop", "r2"]]);
    expect(RISK_WHY).toBe("A serious risk has nothing reducing it");
    expect(s.needsYou.map((x) => x.goal.id)).toEqual(["post"]);
  });

  it("counts them in the line at the top", () => {
    expect(homeSections(projects).summary).toBe("1 question for you · 2 serious risks · 3 projects");
    expect(homeSections([{ ...projects[0]!, seriousRisks: [risk("r1")] }]).summary).toBe("1 serious risk · 1 project");
  });

  it("works for an older server that sends no risks", () => {
    expect(homeSections([projects[2]!]).seriousRisks).toEqual([]);
  });
});

describe("goals whose checks failed in Inbox", () => {
  const projects = [
    { id: "a", name: "Shop", root: "/a", goals: [g("cart", "active"), g("pay", "active", { waitingOnYou: true, openQuestions: 1 })], failedChecks: [{ id: "cart", title: "CART" }, { id: "pay", title: "PAY" }] },
    { id: "b", name: "Blog", root: "/b", goals: [g("post", "active")] },
  ];

  it("lists them in plain words, once each: a goal already there says it beside its other reasons", () => {
    const s = homeSections(projects);
    expect(CHECKS_WHY).toBe("Checks failed on its latest work");
    expect(s.failedChecks.map((x) => [x.project.name, x.goal.id])).toEqual([["Shop", "cart"]]);
    expect(s.needsYou.map((x) => [x.goal.id, x.why])).toEqual([["pay", `A question for you · ${CHECKS_WHY}`]]);
    expect(s.inProgress.map((x) => x.goal.id)).toEqual(["post"]);
  });

  it("counts them in the line at the top", () => {
    expect(homeSections(projects).summary).toBe("1 question for you · 2 goals with failed checks · 1 in progress · 2 projects");
  });

  it("works for an older server that sends none", () => {
    expect(homeSections([projects[1]!]).failedChecks).toEqual([]);
  });
});

describe("manual tests, put off with Not now", () => {
  const overview = [
    { id: "a", name: "Shop", root: "/a", goals: [g("pay", "active", { waitingOnYou: true, untriedTests: 2 }), g("ask", "active", { waitingOnYou: true, untriedTests: 1, openQuestions: 1 })] },
  ];

  it("moves a goal that only has manual tests out of Inbox", () => {
    const s = homeSections(overview, { "a/pay": 2, "a/ask": 1 });
    expect(s.needsYou.map((x) => [x.goal.id, x.why])).toEqual([["ask", "A question for you"]]);
    expect(s.inProgress.map((x) => x.goal.id)).toEqual(["pay"]);
  });

  it("brings it back when the AI adds something new to try", () => {
    const s = homeSections(overview, { "a/pay": 1 });
    expect(s.needsYou.map((x) => x.goal.id)).toContain("pay");
  });

  it("says whether the reason can be put off", () => {
    const s = homeSections(overview);
    expect(s.needsYou.map((x) => [x.goal.id, x.canPutOff])).toEqual([["pay", true], ["ask", true]]);
    expect(homeSections([{ ...overview[0]!, goals: [g("q", "active", { waitingOnYou: true, openQuestions: 1 })] }]).needsYou[0]!.canPutOff).toBe(false);
  });

  it("works in the sidebar too", () => {
    const goals = [g("pay", "active", { waitingOnYou: true, untriedTests: 2 })];
    expect(sidebarSections(goals, { pay: 2 }).map((x) => x.label)).toEqual(["In progress"]);
    expect(sidebarSections(goals, { pay: 1 }).map((x) => x.label)).toEqual(["Inbox"]);
  });

  it("keeps a goal the server says waits on you when it gives no reasons (an older Progressor)", () => {
    expect(sidebarSections([{ ...g("old", "active"), waitingOnYou: true, untriedTests: undefined as unknown as number }], {}).map((x) => x.label)).toEqual(["Inbox"]);
  });
});

describe("the sidebar", () => {
  it("groups goals: needs you, in progress, up next; finished goals are left to their own group", () => {
    const goals = [g("a", "active"), g("b", "paused", { waitingOnYou: true }), g("c", "planned"), g("d", "paused"), g("e", "active", { waitingOnYou: true })];
    const s = sidebarSections(goals);
    expect(s.map((x) => [x.label, x.goals.map((y) => y.id)])).toEqual([
      ["Inbox", ["b", "e"]],
      ["In progress", ["a"]],
      ["Up next", ["c", "d"]],
    ]);
  });

  it("puts a goal waiting on your tests under Inbox, and under Up next once its tests are put off", () => {
    const goals = [g("t", "testing", { waitingOnYou: true, untriedTests: 2 })];
    expect(sidebarSections(goals).map((x) => x.label)).toEqual(["Inbox"]);
    expect(sidebarSections(goals, { t: 2 }).map((x) => x.label)).toEqual(["Up next"]);
    expect(homeSections([{ id: "p", name: "P", root: "/p", goals }]).needsYou.map((x) => x.goal.id)).toEqual(["t"]);
    expect(homeSections([{ id: "p", name: "P", root: "/p", goals }]).projects[0]!.open).toBe(1);
  });

  it("leaves out a group with nothing in it", () => {
    expect(sidebarSections([g("a", "planned")]).map((x) => x.label)).toEqual(["Up next"]);
  });
});

describe("Inbox box", () => {

  it("sits in a box of a fixed height, medium unless chosen, that scrolls inside", () => {
    expect(NEEDS_BOX_DEFAULT).toBe("medium");
    expect(NEEDS_BOX_PX.short).toBeLessThan(NEEDS_BOX_PX.medium);
    expect(NEEDS_BOX_PX.medium).toBeLessThan(NEEDS_BOX_PX.tall);
    expect(isNeedsBox("tall")).toBe(true);
    expect(isNeedsBox("huge")).toBe(false);
    expect(isNeedsBox(undefined)).toBe(false);
  });
});

describe("a calm Inbox: what needs you first, manual tests folded by project", () => {
  const p = (id: string, goals: ReturnType<typeof g>[], extra: Record<string, unknown> = {}) => ({ id, name: id.toUpperCase(), root: `/${id}`, goals, ...extra });
  const projects = [
    p("bindery", [g("t1", "testing", { waitingOnYou: true, untriedTests: 50 }), g("t2", "paused", { waitingOnYou: true, untriedTests: 36 })]),
    p("shop", [g("pay", "active", { waitingOnYou: true, openQuestions: 1, untriedTests: 2 }), g("cart", "active"), g("ship", "active", { waitingOnYou: true, waitingSteps: 2 })], { failedChecks: [{ id: "cart", title: "CART" }] }),
    p("blog", [g("post", "paused")], { seriousRisks: [{ id: "r1", title: "Leak" }] }),
  ];

  it("lists questions, tasks to check, failed checks and serious risks first, without the manual tests", () => {
    const { urgent } = inboxParts(homeSections(projects));
    expect(urgent.map((x) => [x.project.id, x.items.map((i) => [i.kind, i.id, i.why])])).toEqual([
      ["shop", [["goal", "pay", "A question for you"], ["goal", "ship", "2 tasks to check"], ["checks", "cart", CHECKS_WHY]]],
      ["blog", [["risk", "r1", RISK_WHY]]],
    ]);
  });

  it("folds manual tests into one line per project, the goals inside", () => {
    const { tests } = inboxParts(homeSections(projects));
    expect(tests.map((x) => [x.project.id, x.count, x.goals.map((y) => [y.goal.id, y.count, y.key])])).toEqual([
      ["bindery", 86, [["t1", 50, "bindery/t1"], ["t2", 36, "bindery/t2"]]],
      ["shop", 2, [["pay", 2, "shop/pay"]]],
    ]);
  });

  it("leaves out tests put off with Not now", () => {
    const { tests } = inboxParts(homeSections(projects, { "bindery/t1": 50, "bindery/t2": 36 }));
    expect(tests.map((x) => x.project.id)).toEqual(["shop"]);
  });

  it("counts only what needs you in the line at the top, tests by number, not goals", () => {
    expect(homeSections(projects).summary).toBe("1 question for you · 2 tasks to check · 1 goal with failed checks · 1 serious risk · 88 manual tests in 2 projects · 3 projects");
    expect(homeSections([projects[0]!]).summary).toBe("86 manual tests · 1 project");
  });

  it("still names a goal an older server says waits on you without saying why", () => {
    const old = [p("old", [{ ...g("x", "active"), waitingOnYou: true, untriedTests: undefined as unknown as number }])];
    expect(inboxParts(homeSections(old)).urgent[0]!.items.map((i) => [i.id, i.why])).toEqual([["x", "Waiting on you"]]);
    expect(homeSections(old).summary).toBe("1 goal waits on you · 1 project");
  });
});

describe("what a project card says", () => {
  it("counts finished goals out of the ones not cancelled, names what the AI is on, and when it last changed something", () => {
    const facts = projectFacts([
      { ...g("a", "done"), updatedAt: 100 },
      { ...g("b", "dropped"), updatedAt: 900 },
      { ...g("c", "active"), currentStep: "Write the tests", updatedAt: 300 },
      { ...g("d", "active"), updatedAt: 200 },
      g("e", "planned"),
    ]);
    expect(facts).toEqual({ finished: 1, of: 4, working: [{ id: "c", title: "C", step: "Write the tests" }, { id: "d", title: "D" }], lastChange: 900 });
  });

  it("has nothing to say about an empty project", () => {
    expect(projectFacts([])).toEqual({ finished: 0, of: 0, working: [] });
  });
});

describe("In progress names the task", () => {
  it("says the task a goal is on, else how far it is", () => {
    expect(workingWords({ done: 1, total: 4, currentStep: "Write the tests" })).toBe("Now: Write the tests · 1 of 4 tasks");
    expect(workingWords({ done: 1, total: 4 })).toBe("1 of 4 tasks");
  });
});

describe("a project in the sidebar", () => {
  it("has a letter tile from its name: the first letters of its first two words, else its first letter", () => {
    expect(projectInitials("Progressor")).toBe("P");
    expect(projectInitials("bindery")).toBe("B");
    expect(projectInitials("my-app")).toBe("MA");
    expect(projectInitials("Recipe box web")).toBe("RB");
    expect(projectInitials("  ")).toBe("?");
    expect(projectInitials("2048_game")).toBe("2G");
  });

  it("says how many things need you in each project and which ones the AI is working on", () => {
    const projects = [
      { id: "p", name: "P", root: "/p", goals: [{ ...g("a", "active"), waitingOnYou: true, openQuestions: 1 }, g("b", "active")] },
      { id: "q", name: "Q", root: "/q", goals: [g("c", "planned")], seriousRisks: [{ id: "r1", title: "Risk" }] },
      { id: "z", name: "Z", root: "/z", goals: [g("d", "done")] },
    ];
    const facts = sidebarFacts(projects, homeSections(projects));
    expect(facts.get("p")).toEqual({ needs: 1, working: true });
    expect(facts.get("q")).toEqual({ needs: 1, working: false });
    expect(facts.get("z")).toEqual({ needs: 0, working: false });
  });

  it("counts a project's manual tests as one line, as Inbox folds them", () => {
    const projects = [{ id: "b", name: "B", root: "/b", goals: [g("x", "testing", { waitingOnYou: true, untriedTests: 50 }), g("y", "testing", { waitingOnYou: true, untriedTests: 36 }), g("q", "active", { waitingOnYou: true, openQuestions: 1, untriedTests: 1 })] }];
    expect(sidebarFacts(projects, homeSections(projects)).get("b")).toEqual({ needs: 2, working: true });
  });
});

describe("which parts Home shows (Settings › Home page)", () => {
  it("shows every part until one is hidden, and remembers the hidden ones as one short text", () => {
    expect(HOME_PARTS.map((p) => p.id)).toEqual(["working", "tries", "week", "milestones", "waiting", "projects", "stats"]);
    expect(hiddenParts(undefined).size).toBe(0);
    // "rules" moved to its own page, so a browser that hid it before just forgets it
    expect([...hiddenParts("stats,rules,week,nonsense")]).toEqual(["stats", "week"]);
    expect(showPart(undefined, "stats", false)).toBe("stats");
    expect(showPart("stats", "week", false)).toBe("stats,week");
    expect(showPart("stats,week", "stats", true)).toBe("week");
    expect(showPart("week", "week", true)).toBeUndefined();
  });
});

describe("Home's This week", () => {
  const days = (counts: number[], last = "2026-11-29") => {
    const end = new Date(`${last}T12:00:00`);
    return counts.map((count, i) => {
      const d = new Date(end);
      d.setDate(end.getDate() - (counts.length - 1 - i));
      return { day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, count };
    });
  };

  it("counts the last seven days and sets them beside the seven before", () => {
    const w = weekProgress(days([1, 1, 1, 1, 1, 1, 1, 2, 0, 3, 0, 1, 4, 2]), new Date("2026-11-29T15:00:00"));
    expect(w.days.map((d) => d.count)).toEqual([2, 0, 3, 0, 1, 4, 2]);
    expect(w.total).toBe(12);
    expect(w.before).toBe(7);
    expect(w.words).toBe("12 tasks finished in the last 7 days, 5 more than the week before.");
  });

  it("says so plainly when the week is quiet or slower", () => {
    expect(weekProgress([], new Date("2026-11-29T15:00:00")).words).toBe("Nothing finished in the last 7 days.");
    expect(weekProgress(days([3, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), new Date("2026-11-29T15:00:00")).words).toBe("1 task finished in the last 7 days, 2 fewer than the week before.");
    expect(weekProgress(days([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]), new Date("2026-11-29T15:00:00")).words).toBe("2 tasks finished in the last 7 days.");
    // always seven days, a quiet one at 0
    expect(weekProgress([], new Date("2026-11-29T15:00:00")).days).toHaveLength(7);
  });
});

describe("Home's Manual tests", () => {
  it("lists each goal with manual tests, the longest waiting first", () => {
    const p = { id: "p", name: "Bindery" };
    const g = (id: string, untriedTests: number, oldestUntried?: string) => ({ project: p, goal: { id, title: id, untriedTests, ...(oldestUntried ? { oldestUntried } : {}) } });
    const list = triesBacklog([g("new", 2, "2026-11-28T10:00:00Z"), g("none", 0), g("old", 1, "2026-11-10T10:00:00Z"), g("undated", 3)]);
    expect(list.map((x) => [x.goal.id, x.count])).toEqual([["old", 1], ["new", 2], ["undated", 3]]);
  });
});

describe("Home's Coming up (milestones across projects)", () => {
  const m = (id: string, more: Record<string, unknown>) => ({ id, title: id, status: "open", reached: false, finished: 1, total: 4, ...more });
  const today = new Date("2026-11-29T12:00:00");

  it("shows open milestones not yet reached, soonest first, with how far each is", () => {
    const list = upcomingMilestones([
      { projectId: "a", projectName: "Alpha", milestones: [m("m1", { target: "2026-12-20" }), m("m2", { reached: true, target: "2026-11-01" }), m("m3", { status: "dropped", target: "2026-12-01" })] },
      { projectId: "b", projectName: "Beta", milestones: [m("m1", { target: "2026-12-05", expected: "2026-12-09" }), m("m2", {})] },
    ], today);
    expect(list.map((x) => `${x.projectName} ${x.milestone.id}`)).toEqual(["Beta m1", "Alpha m1", "Beta m2"]);
    expect(list[0]!.when).toBe("Due in 6 days · expected 9 Dec 2026");
    expect(list[1]!.when).toBe("Due in 21 days");
    expect(list[2]!.when).toBe("No date set");
  });

  it("says when one is overdue or due today, and keeps only a few", () => {
    const list = upcomingMilestones([{ projectId: "a", projectName: "A", milestones: [m("m1", { target: "2026-11-26" }), m("m2", { target: "2026-11-29" }), m("m3", { target: "2026-11-30" })] }], today, 2);
    expect(list.map((x) => x.when)).toEqual(["3 days late", "Due today"]);
  });
});

describe("manual tests from projects nobody has worked on lately", () => {
  const DAY = 86_400_000;
  const now = Date.parse("2026-12-11T12:00:00Z");
  const project = (id: string, daysAgo: number | undefined, tests: number) => ({
    id,
    name: id.toUpperCase(),
    root: `/${id}`,
    goals: [g("t1", "paused", { waitingOnYou: tests > 0, untriedTests: tests, ...(daysAgo === undefined ? {} : { updatedAt: now - daysAgo * DAY }) }), g("t2", "paused", { waitingOnYou: tests > 0, untriedTests: tests, updatedAt: now - (daysAgo ?? 0) * DAY - DAY })],
  });
  const projects = [project("fresh", 2, 3), project("edge", 13, 1), project("stale", 20, 5), project("ancient", 90, 4)];

  it("keeps Inbox to the tests of projects that changed in the last 14 days, and says the whole total first in the summary", () => {
    const s = homeSections(projects, {}, now);
    expect(s.needsYou.map((x) => x.project.id)).toEqual(["fresh", "fresh", "edge", "edge"]);
    expect(s.summary).toContain("26 manual tests in 4 projects, 18 of them in 2 projects not worked on for 2 weeks");
    expect(s.summary).not.toContain("8 manual tests");
    // with none older, the line is as it was
    expect(homeSections([projects[0]!, projects[1]!], {}, now).summary).toContain("8 manual tests in 2 projects");
    expect(inboxParts(s).tests.map((t) => [t.project.id, t.count])).toEqual([["fresh", 6], ["edge", 2]]);
  });

  it("folds the older ones into one line by project, deleting nothing", () => {
    const { older } = homeSections(projects, {}, now);
    expect(older.count).toBe(18);
    expect(older.projects.map((p) => [p.project.id, p.count])).toEqual([["stale", 10], ["ancient", 8]]);
    expect(older.projects[0]!.goals.map((x) => x.goal.id)).toEqual(["t1", "t2"]);
    expect(olderLine(older)).toBe("Older projects: 18 manual tests in 2 projects not worked on for 2 weeks");
  });

  it("keeps questions of an old project in the Inbox", () => {
    const old = { id: "o", name: "O", root: "/o", goals: [g("ask", "paused", { waitingOnYou: true, openQuestions: 1, untriedTests: 2, updatedAt: 1 })] };
    const s = homeSections([old], {}, now);
    expect(inboxParts(s).urgent[0]!.items[0]!.why).toBe("A question for you");
    expect(s.older.count).toBe(2);
    expect(inboxParts(s).tests).toEqual([]);
  });

  it("treats a project with no known change time as recent, and says nothing when there is no older one", () => {
    const s = homeSections([project("unknown", undefined, 0), { id: "x", name: "X", root: "/x", goals: [{ ...g("a", "paused", { waitingOnYou: true, untriedTests: 2 }) }] }], {}, now);
    expect(s.needsYou.map((x) => x.project.id)).toEqual(["x"]);
    expect(s.older.count).toBe(0);
    expect(olderLine(s.older)).toBe("");
  });
});
