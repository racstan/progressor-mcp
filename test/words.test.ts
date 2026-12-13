import { describe, expect, it } from "vitest";
import { computeSchedule } from "../src/schedule.js";
import {
  messageStateWords,
  talkSummary,
  GOAL_WORD,
  STEP_HINT,
  STEP_MARK,
  STEP_WORD,
  ago,
  countsLine,
  datesLine,
  datesTitle,
  exactDate,
  sentWords,
  whenWords,
  finishWords,
  goalState,
  goalTime,
  estimateQuality,
  handTestsLine,
  handTestsOpen,
  isBadge,
  noteOrigin,
  scheduleLine,
  statusClass,
  statusLine,
  stepOf,
  stepTime,
  estimateWords,
  driftWords,
  stepTimes,
  stepWhen,
  underWay,
} from "../src/ui/words.js";

const MIN = 60_000;
const now = Date.parse("2026-10-20T12:00:00Z");

describe("plain words", () => {
  it("names every status in everyday words", () => {
    expect(GOAL_WORD).toEqual({ planned: "Not started", active: "In progress", paused: "Paused", testing: "Waiting on your tests", done: "Finished", dropped: "Cancelled" });
    expect(STEP_WORD.pending).toBe("To do");
    expect(STEP_WORD["in progress"]).toBe("Working on it");
    expect(STEP_WORD.dropped).toBe("Cancelled");
    expect(STEP_WORD.open).toBe("Detour under way");
    expect(STEP_WORD["with a helper"]).toBe("With a subagent");
    expect(STEP_WORD["waiting on you"]).toBe("Waiting on you");
    expect(STEP_WORD.checked).toBe("Checked");
    expect(STEP_WORD.released).toBe("Released");
    for (const hint of Object.values(STEP_HINT)) expect(hint).not.toMatch(/merge[^d]|helper agent/i);
    for (const word of Object.values(STEP_WORD)) expect(word).not.toMatch(/recalibrat|merge|pending|dropped/i);
  });

  it("says how long ago, roughly", () => {
    expect(ago(now - 20_000, now)).toBe("just now");
    expect(ago(now - 2 * MIN, now)).toBe("2 min ago");
    expect(ago(now - 90 * MIN, now)).toBe("1 h ago");
    expect(ago(now - 50 * 60 * MIN, now)).toBe("2 days ago");
    expect(ago(now - 26 * 60 * MIN, now)).toBe("1 day ago");
  });
});

describe("which task", () => {
  it("counts the task being worked on, leaving cancelled tasks out", () => {
    expect(stepOf(["done", "dropped", "in progress", "pending"])).toEqual({ step: 2, of: 3 });
    expect(stepOf(["done", "pending", "pending"])).toEqual({ step: 2, of: 3 });
    expect(stepOf(["done", "done"])).toEqual({ step: 2, of: 2 });
    expect(stepOf([])).toEqual({ step: 0, of: 0 });
  });
});

describe("what the AI is doing", () => {
  const active = { status: "active", updatedAt: now - 2 * MIN };
  it("says a built goal waits on the person's tests, not that it is paused", () => {
    const s = goalState({ status: "testing", updatedAt: now - 3 * 60 * MIN, running: undefined, waitingOnYou: true }, now);
    expect(s).toMatchObject({ state: "you", label: "Waiting on your tests" });
    expect(s.hint).toMatch(/finishes by itself/);
    expect(goalState({ status: "testing", updatedAt: undefined, running: undefined }, now).label).toBe("Waiting on your tests");
  });
  it("is working while its chat is open and the plan changed lately", () => {
    expect(goalState({ ...active, running: true }, now).state).toBe("working");
  });
  it("is waiting when its chat is open but nothing changed for a while", () => {
    const s = goalState({ ...active, updatedAt: now - 40 * MIN, running: true }, now);
    expect(s.state).toBe("waiting");
    expect(s.hint).toMatch(/check the chat/i);
  });
  it("is working, not waiting, while tasks are with subagents, however quiet the plan is", () => {
    const quiet = { ...active, updatedAt: now - 60 * MIN, running: true };
    expect(goalState({ ...quiet, helpers: 3 }, now)).toMatchObject({ state: "working", label: "Subagents working" });
    expect(goalState({ ...quiet, helpers: 1 }, now).hint).toMatch(/a task to subagents/);
    expect(goalState({ ...quiet, helpers: 0 }, now).state).toBe("waiting");
  });
  it("still puts waiting on you, a closed chat and a paused goal ahead of subagents", () => {
    const g = { ...active, running: true, helpers: 2 };
    expect(goalState({ ...g, waitingOnYou: true }, now).state).toBe("you");
    expect(goalState({ ...g, running: false }, now).state).toBe("stopped");
    expect(goalState({ ...g, running: undefined }, now).state).toBe("paused");
    expect(goalState({ ...g, status: "done" }, now).state).toBe("finished");
  });
  it("has stopped when its chat closed", () => {
    expect(goalState({ ...active, running: false }, now).state).toBe("stopped");
  });
  it("follows the Goal otherwise", () => {
    expect(goalState({ status: "paused", updatedAt: now, running: undefined }, now).state).toBe("paused");
    expect(goalState({ status: "planned", updatedAt: now, running: undefined }, now).state).toBe("planned");
    expect(goalState({ status: "done", updatedAt: now, running: undefined }, now).state).toBe("finished");
    expect(goalState({ status: "dropped", updatedAt: now, running: undefined }, now).state).toBe("cancelled");
  });
  it("explains every state in plain words", () => {
    for (const status of ["active", "paused", "planned", "done", "dropped"])
      for (const running of [true, false, undefined]) {
        const s = goalState({ status, updatedAt: now, running }, now);
        expect(s.label).toBeTruthy();
        expect(s.hint).not.toMatch(/session|claim|goal_|task|detour/i);
      }
  });
});

describe("the status line", () => {
  const steps = ["done", "done", "in progress", "pending", "pending", "pending", "pending"];
  it("says who is working, which task and when it last changed", () => {
    expect(statusLine({ status: "active", updatedAt: now - 2 * MIN, running: true }, steps, now)).toBe(
      "AI working · task 3 of 7 · last update 2 min ago",
    );
    expect(statusLine({ status: "active", updatedAt: now - 60 * MIN, running: false }, steps, now)).toBe(
      "AI stopped · task 3 of 7 · last update 1 h ago",
    );
  });
  it("keeps it short for work not started, finished or cancelled", () => {
    expect(statusLine({ status: "planned", updatedAt: now, running: undefined }, ["pending", "pending"], now)).toBe("Not started · 2 tasks");
    expect(statusLine({ status: "done", updatedAt: now - 3 * 24 * 60 * MIN, running: undefined }, ["done", "dropped", "done"], now)).toBe(
      "Finished 3 days ago · 2 tasks",
    );
    expect(statusLine({ status: "dropped", updatedAt: now, running: undefined }, ["pending"], now)).toBe("Cancelled");
  });
  it("says when a Goal has no tasks yet", () => {
    expect(statusLine({ status: "active", updatedAt: now, running: true }, [], now)).toBe("AI working · no tasks yet · last update just now");
  });
  it("counts the subagents instead of the task while they work", () => {
    const quiet = { status: "active", updatedAt: now - 19 * MIN, running: true };
    expect(statusLine(quiet, ["with a helper", "with a helper", "checked", "with a helper", "pending"], now)).toBe(
      "Subagents working · 3 of 5 tasks with subagents · last update 19 min ago",
    );
    expect(statusLine(quiet, ["done", "with a helper"], now)).toBe("Subagents working · 1 of 2 tasks with a subagent · last update 19 min ago");
    // A checked task is the AI's own turn to merge it: with no subagent left, a quiet plan is the AI waiting.
    expect(statusLine(quiet, ["checked", "pending"], now)).toBe("AI waiting · task 1 of 2 · last update 19 min ago");
  });
});

describe("the newer task states", () => {
  it("has a word, a mark and a CSS class for every status a task can have", () => {
    for (const status of ["pending", "in progress", "with a helper", "waiting on you", "checked", "done", "released", "dropped"]) {
      expect(STEP_WORD[status], status).toBeTruthy();
      expect(STEP_MARK[status], status).toBeDefined();
      expect(statusClass(status)).not.toMatch(/ /);
    }
    expect(statusClass("waiting on you")).toBe("waiting-on-you");
    expect(["with a helper", "waiting on you", "checked", "released"].every(isBadge)).toBe(true);
    expect(["pending", "in progress", "done", "dropped"].some(isBadge)).toBe(false);
  });

  it("counts released tasks as done, and any task under way as the current one", () => {
    expect(stepOf(["released", "done", "waiting on you", "pending"])).toEqual({ step: 3, of: 4 });
    expect(stepOf(["done", "with a helper", "in progress"])).toEqual({ step: 2, of: 3 });
    expect(stepOf(["released", "released"])).toEqual({ step: 2, of: 2 });
  });

  it("puts a Goal waiting on the Developer ahead of every other state while it is open", () => {
    const g = { status: "active", updatedAt: now - 60 * MIN, running: false, waitingOnYou: true };
    expect(goalState(g, now)).toMatchObject({ state: "you", label: "Waiting on you" });
    expect(goalState({ ...g, status: "paused", running: undefined }, now).state).toBe("you");
    expect(goalState({ ...g, status: "done" }, now).state).toBe("finished");
    expect(goalState({ ...g, status: "planned" }, now).state).toBe("planned");
    expect(goalState({ ...g, waitingOnYou: false }, now).state).toBe("stopped");
    expect(statusLine(g, ["done", "waiting on you", "pending"], now)).toBe("Waiting on you · task 2 of 3 · last update 1 h ago");
  });

  it("sums up the tasks that need an eye, in plain words", () => {
    expect(countsLine({ pending: 2, "waiting on you": 1, "with a helper": 2, checked: 0, done: 3 })).toBe("1 waiting on you · 2 with a subagent");
    expect(countsLine({ pending: 2, done: 1 })).toBe("");
  });

  it("says what a Goal's tasks are doing, the Developer's own first", () => {
    const step = (title: string, status: string) => ({ title, status });
    expect(underWay([step("A", "in progress"), step("B", "waiting on you")])).toBe('waiting on you for "B"');
    expect(underWay([step("A", "waiting on you"), step("B", "waiting on you")])).toBe("waiting on you for 2 tasks");
    expect(underWay([step("A", "done"), step("B", "in progress")])).toBe('working on "B"');
    expect(underWay([step("A", "with a helper"), step("B", "pending")])).toBe('"A" is with a subagent');
    expect(underWay([step("A", "with a helper"), step("B", "with a helper")])).toBe("2 tasks are with subagents");
    expect(underWay([step("A", "checked")])).toBe('"A" is checked, not released yet');
    expect(underWay([step("A", "done"), step("B", "pending")])).toBeUndefined();
  });

  it("says where a note was found, by the title of that Goal", () => {
    const goals = [{ ref: "progressor://login", title: "Let people sign in" }];
    expect(noteOrigin("progressor://login", goals)).toBe("Found while working on Let people sign in");
    expect(noteOrigin("progressor://gone", goals)).toBe("Found while working on another goal");
    expect(noteOrigin(undefined, goals)).toBeUndefined();
  });
});

describe("the schedule in plain words", () => {
  const at = new Date(now);
  const task = (id: string, status: string, estimate?: number) => ({ id, title: `Task ${id}`, status: status as any, spent: 0, ...(estimate ? { estimate } : {}), ...(status === "with a helper" ? { timingSince: at.toISOString() } : {}) });
  const phase8 = { goal: { id: "phase-8", title: "Phase 8", status: "active" as const }, tasks: [task("t1", "with a helper", 120), task("t2", "with a helper", 60), task("t3", "pending", 240), task("t4", "pending"), task("t5", "pending"), task("t6", "pending")] };
  const later = { goal: { id: "later", title: "Later", status: "planned" as const, estimate: 120 }, tasks: [] };

  it("says what runs now, what is next and when the goal and the whole plan should be done", () => {
    const s = computeSchedule([phase8, later], 2, at);
    expect(scheduleLine(s, "phase-8")).toBe(
      "Now: 2 subagents busy, at most 2 at once · Next: Task t3, then Task t4 · Phase 8 done in about 5 h (3 tasks not estimated) · all goals done in about 5 h (3 tasks not estimated)",
    );
  });

  it("says when more subagents are busy than allowed, and says nothing without estimates or a limit", () => {
    const busy = { goal: phase8.goal, tasks: [task("t1", "with a helper"), task("t2", "with a helper"), task("t3", "with a helper")] };
    expect(scheduleLine(computeSchedule([busy], 2, at))).toBe("Now: 3 subagents busy, more than the 2 allowed at once");
    expect(scheduleLine(computeSchedule([busy], undefined, at))).toBeUndefined();
  });

  it("says a goal's estimate and finish, and tasks not estimated instead of a time", () => {
    const s = computeSchedule([phase8, { goal: { id: "x", title: "X", status: "planned" as const }, tasks: [task("t1", "pending")] }], undefined, at);
    expect(goalTime(s.goals[0])).toBe("Estimated 7 h · done in about 5 h (3 tasks not estimated)");
    expect(goalTime(s.goals[1])).toBe("1 task not estimated");
    expect(finishWords({ finish: 0, left: 0, unknown: 0 })).toBeUndefined();
    expect(goalTime(undefined)).toBeUndefined();
  });

  it("says when a goal's time is adjusted for how long tasks really take", () => {
    const g = { goal: { id: "g", title: "G", status: "active" as const }, tasks: [task("t1", "pending", 120)] };
    expect(goalTime(computeSchedule([g], undefined, at, 1.5).goals[0])).toBe("Estimated 2 h · done in about 3 h (adjusted for how long tasks really take)");
    expect(goalTime(computeSchedule([g], undefined, at).goals[0])).toBe("Estimated 2 h · done in about 2 h");
  });

  it("tells in plain words how good the estimates are", () => {
    expect(estimateQuality({ learn: true, window: 20, factor: undefined, samples: 3 })).toEqual(["Too early to say: 3 of the 5 finished tasks needed have both an estimate and a time."]);
    expect(estimateQuality({ learn: true, window: 20, factor: 1.4, samples: 20 }).join(" ")).toContain("about 1.4× as long as estimated");
    // a dashboard still running an older version sends statistics without this part: say so, don't fail the page
    expect(estimateQuality(undefined)).toEqual(["Not known yet: restart your AI's app so the dashboard runs the new version."]);
    expect(estimateQuality({ learn: false, window: 20, factor: 1.4, samples: 20 }).join(" ")).toContain("switched off");
    expect(estimateQuality({ learn: true, window: 20, factor: 1.1, samples: 8 })[0]).toBe("Estimates have been about right.");
  });

  it("compares a task's estimate with its time, counting a stretch still running", () => {
    expect(stepTime({ status: "done", estimate: 45, spent: 70 })).toBe("Took 1 h 10 m, estimated 45 m");
    expect(stepTime({ status: "with a helper", estimate: 45, spent: 10, timingSince: new Date(now - 20 * MIN).toISOString() }, now)).toBe("30 m so far, estimated 45 m");
    expect(stepTime({ status: "pending", estimate: 45 })).toBe("Estimated 45 m");
    expect(stepTime({ status: "pending" })).toBeUndefined();
  });
});

describe("the manual tests by hand", () => {
  const tests = [{ result: "pending" }, { result: "pending" }, { result: "works" }, { result: "doesn't work" }, { result: "won't test" }];
  it("sums them up in everyday words, leaving out what there is none of", () => {
    expect(handTestsLine(tests)).toBe("2 to try · 1 works · 1 doesn't work · 1 won't test");
    expect(handTestsLine([{ result: "works" }])).toBe("1 works");
    expect(handTestsLine([])).toBe("");
  });
  it("counts what is still to try", () => {
    expect(handTestsOpen(tests)).toBe(2);
    expect(handTestsOpen([{ result: "works" }])).toBe(0);
  });
});

describe("talking with your AI", () => {
  it("says where a message stands in everyday words", () => {
    expect(messageStateWords("new")).toBe("sent; your AI reads it at its next update");
    expect(messageStateWords("seen")).toBe("read by your AI");
    expect(messageStateWords("replied")).toBe("answered");
  });

  it("sums up what was said before", () => {
    expect(talkSummary([{ state: "replied" }], [])).toBe("1 message");
    expect(talkSummary([{ state: "new" }, { state: "seen" }], [{}])).toBe("2 messages, 2 not answered yet · 1 answer you gave");
    expect(talkSummary([], [{}, {}])).toBe("2 answers you gave");
  });

  it("a goal with a question for you is waiting on you", () => {
    expect(goalState({ status: "active", updatedAt: undefined, running: true, waitingOnYou: true }).hint).toBe(
      "Your AI is waiting on you: a task to check or a question to answer. Open the goal to see what.",
    );
  });
});

describe("dates on everything", () => {
  // Local times, so the words match wherever the tests run.
  const at = (day: number, h: number, m: number, month = 9, year = 2026) => new Date(year, month, day, h, m).getTime();
  const NOW = at(28, 16, 0);
  const stamp = (t: number, by: "AI" | "Developer" = "AI") => ({ at: new Date(t).toISOString(), by });

  it("says the time of day, with today, yesterday or the date before it", () => {
    expect(whenWords(new Date(at(28, 9, 5)).toISOString(), NOW)).toBe("today 09:05");
    expect(whenWords(new Date(at(27, 23, 40)).toISOString(), NOW)).toBe("yesterday 23:40");
    expect(whenWords(new Date(at(3, 15, 30)).toISOString(), NOW)).toBe("3 Oct 15:30");
    expect(whenWords(new Date(at(3, 15, 30, 11, 2025)).toISOString(), NOW)).toBe("3 Dec 2025 15:30");
    expect(whenWords("not a date", NOW)).toBe("");
  });

  it("says when something was added and updated, and by whom", () => {
    expect(datesLine({ added: stamp(at(28, 14, 0)), updated: stamp(at(28, 15, 50)) }, NOW)).toBe("Added today 14:00 by your AI · updated 15:50");
    expect(datesLine({ added: stamp(at(28, 15, 55), "Developer") }, NOW)).toBe("Added today 15:55 by you");
  });

  it("gives the day again for an update on another day", () => {
    expect(datesLine({ added: stamp(at(26, 10, 0)), updated: stamp(at(28, 9, 0)) }, NOW)).toBe("Added 26 Oct 10:00 by your AI · updated today 09:00");
  });

  it("leaves out the update when it is the same moment as the adding, or is missing", () => {
    expect(datesLine({ added: stamp(at(28, 15, 30)), updated: stamp(at(28, 15, 30)) }, NOW)).toBe("Added today 15:30 by your AI");
    expect(datesLine({ added: stamp(at(28, 15, 30)), updated: undefined }, NOW)).toBe("Added today 15:30 by your AI");
  });

  it("names who updated it only when that is not who added it", () => {
    expect(datesLine({ added: stamp(at(28, 14, 0)), updated: stamp(at(28, 15, 50), "Developer") }, NOW)).toBe("Added today 14:00 by your AI · updated 15:50 by you");
  });

  it("still says when something was updated if its adding is not known", () => {
    expect(datesLine({ updated: stamp(at(28, 15, 50)) }, NOW)).toBe("Updated today 15:50 by your AI");
  });

  it("is empty when nothing is known", () => {
    expect(datesLine({}, NOW)).toBe("");
    expect(datesLine({ added: { at: "not a date", by: "AI" } }, NOW)).toBe("");
  });

  it("gives the full date and time, and how long ago, in the hover", () => {
    expect(exactDate(new Date(2026, 9, 28, 15, 30).toISOString())).toBe("28 Oct 2026, 15:30");
    expect(exactDate(new Date(2026, 0, 3, 9, 5).toISOString())).toBe("3 Jan 2026, 09:05");
    expect(exactDate("not a date")).toBe("");
    expect(datesTitle({ added: stamp(at(28, 14, 0)), updated: stamp(at(28, 15, 50)) }, NOW)).toBe("Added 28 Oct 2026, 14:00 (2 h ago) · updated 28 Oct 2026, 15:50 (10 min ago)");
    expect(datesTitle({}, NOW)).toBe("");
  });

  it("says when a message was sent and answered", () => {
    expect(sentWords({ sentAt: stamp(at(28, 15, 55)).at }, NOW)).toBe("sent today 15:55");
    expect(sentWords({ sentAt: stamp(at(28, 15, 55)).at, repliedAt: stamp(at(28, 15, 58)).at }, NOW)).toBe("sent today 15:55 · answered 15:58");
    expect(sentWords({}, NOW)).toBe("");
  });
});

describe("when a task was started and finished", () => {
  const at = (day: number, h: number, m: number) => new Date(2026, 9, day, h, m).toISOString();
  const NOW = new Date(2026, 9, 28, 16, 0).getTime();

  it("puts a short time at the end of the row: only the clock for today", () => {
    expect(stepWhen({ status: "done", startedAt: at(28, 13, 50), finishedAt: at(28, 14, 2) }, NOW)).toBe("Done 14:02");
    expect(stepWhen({ status: "released", finishedAt: at(27, 23, 40) }, NOW)).toBe("Released yesterday 23:40");
    expect(stepWhen({ status: "dropped", finishedAt: at(3, 9, 0) }, NOW)).toBe("Cancelled 3 Oct 09:00");
    expect(stepWhen({ status: "in progress", startedAt: at(28, 13, 50) }, NOW)).toBe("Working on it · since 13:50");
    expect(stepWhen({ status: "in progress" }, NOW)).toBe("Working on it");
    expect(stepWhen({ status: "waiting on you", startedAt: at(28, 13, 50) }, NOW)).toBe("Inbox");
    expect(stepWhen({ status: "pending" }, NOW)).toBe("");
  });

  it("uses when an older finished task last changed, which is when it was finished", () => {
    expect(stepWhen({ status: "done", updated: { at: at(28, 11, 5) } }, NOW)).toBe("Done 11:05");
    expect(stepWhen({ status: "done" }, NOW)).toBe("");
  });

  it("says both in the details, with the exact times on hover", () => {
    const t = { status: "done", startedAt: at(28, 13, 50), finishedAt: at(28, 14, 2) };
    expect(stepTimes(t, NOW)).toEqual({ line: "Started today 13:50 · finished 14:02", title: expect.stringMatching(/^Started 28 Oct 2026, 13:50 \(.+\) · finished 28 Oct 2026, 14:02 \(.+\)$/) });
    expect(stepTimes({ status: "dropped", finishedAt: at(27, 9, 0) }, NOW).line).toBe("Cancelled yesterday 09:00");
    expect(stepTimes({ status: "in progress", startedAt: at(26, 9, 0) }, NOW).line).toBe("Started 26 Oct 09:00");
    expect(stepTimes({ status: "pending" }, NOW).line).toBe("");
  });
});

describe("statistics in words", () => {
  it("compares the time tasks took with their estimates", () => {
    expect(estimateWords({ steps: 0, estimated: 0, spent: 0, withinEstimate: 0 })).toBe("No finished task has both an estimate and a time yet.");
    expect(estimateWords({ steps: 4, estimated: 100, spent: 140, withinEstimate: 1 })).toBe("Of all 4 finished tasks with an estimate and a recorded time, 1 was done within its estimate.");
    expect(estimateWords({ steps: 1, estimated: 100, spent: 105, withinEstimate: 0 })).toBe("Of the 1 finished task with an estimate and a recorded time, 0 were done within their estimate.");
    expect(estimateWords({ steps: 3, estimated: 100, spent: 40, withinEstimate: 3 })).toBe("Of all 3 finished tasks with an estimate and a recorded time, 3 were done within their estimate.");
  });

  it("says how often work drifted", () => {
    expect(driftWords({ sideTrips: 0, goalsWithSideTrips: 0, goals: 5 })).toBe("No detours: the work kept to the plan.");
    expect(driftWords({ sideTrips: 3, goalsWithSideTrips: 2, goals: 10 })).toBe("3 detours, in 2 of 10 goals.");
    expect(driftWords({ sideTrips: 1, goalsWithSideTrips: 1, goals: 1 })).toBe("1 detour, in 1 of 1 goal.");
  });
});

describe("what git said about a finished task", () => {
  it("says how many commits and on which branch, in plain words", async () => {
    const { commitsLabel, testsLabel } = await import("../src/ui/words.js");
    expect(commitsLabel({ commits: ["a1b2c3d", "b2c3d4e"], branch: "main" })).toBe("2 commits on main");
    expect(commitsLabel({ commits: ["a1b2c3d"] })).toBe("1 commit");
    expect(commitsLabel({ branch: "main" })).toBe("on main");
    expect(commitsLabel({})).toBeUndefined();
    expect(testsLabel("715 passed")).toBe("Tests: 715 passed");
    expect(testsLabel(" ")).toBeUndefined();
  });
});

describe("a goal that waits on another", () => {
  it("says it is waiting, and on what", async () => {
    const { goalState, waitsChip, WAITING_ON_GOAL } = await import("../src/ui/words.js");
    expect(goalState({ status: "planned", updatedAt: undefined, running: undefined, blocked: true }).label).toBe(WAITING_ON_GOAL);
    expect(goalState({ status: "planned", updatedAt: undefined, running: undefined }).label).toBe("Not started");
    expect(waitsChip([{ raw: "login", title: "Login", state: "open" }, { raw: "api/x", state: "finished" }])).toBe("Waits on Login");
    expect(waitsChip([{ raw: "api/x", state: "unknown" }])).toBeUndefined();
  });
});
