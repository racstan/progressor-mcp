import { describe, expect, it } from "vitest";
import { stuckAcross, stuckWords } from "../src/stuck.js";

const goal = (id: string, extra: object = {}) => ({ id, title: `Goal ${id}`, status: "active", ...extra });

describe("stuckAcross", () => {
  it("is empty when nothing waits", () => {
    expect(stuckAcross([{ id: "p", name: "P", goals: [goal("a")] }])).toEqual({ count: 0, groups: [] });
  });

  it("finds each way a goal is stuck, in plain words", () => {
    const { groups } = stuckAcross([
      {
        id: "p", name: "P",
        goals: [
          goal("a", { waitingSteps: 2, oldestWaiting: "2026-11-01T00:00:00.000Z", openQuestions: 1, untriedTests: 3, oldestUntried: "2026-10-01T00:00:00.000Z" }),
          goal("b", { blocked: true, blockedOn: ["Goal a", "Goal c"] }),
          goal("c", { staleClaim: true }),
        ],
        failedChecks: [{ id: "a", title: "Goal a" }],
        waitingOnOthers: [{ goal: "b", goalTitle: "Goal b", step: "t1", title: "Sign", waitingFor: "Priya", need: "send the contract" }],
      },
    ]);
    const why = groups[0]!.items.map((i) => `${i.kind}:${i.goal}:${i.why}`);
    expect(why).toContain("your-step:a:2 tasks waiting on you");
    expect(why).toContain("question:a:A question for you");
    expect(why).toContain("untried:a:3 manual tests to try");
    expect(why).toContain("blocked:b:Waits for Goal a and Goal c");
    expect(why).toContain("claim:c:Held by a chat that has closed");
    expect(why).toContain("checks:a:Checks failed on its latest work");
    expect(why).toContain("others:b:Waiting on Priya: send the contract");
  });

  it("lists the oldest first, undated last, and the project with the oldest first", () => {
    const { groups, count } = stuckAcross([
      { id: "new", name: "New", goals: [goal("x", { untriedTests: 1, oldestUntried: "2026-12-01T00:00:00.000Z" })] },
      { id: "undated", name: "Undated", goals: [goal("u", { staleClaim: true })] },
      { id: "old", name: "Old", goals: [goal("y", { untriedTests: 1, oldestUntried: "2026-09-01T00:00:00.000Z" }), goal("z", { waitingSteps: 1, oldestWaiting: "2026-08-01T00:00:00.000Z" })] },
    ]);
    expect(groups.map((g) => g.projectId)).toEqual(["old", "new", "undated"]);
    expect(groups[0]!.items.map((i) => i.goal)).toEqual(["z", "y"]);
    expect(count).toBe(4);
  });

  it("leaves finished and dropped goals out", () => {
    const { count } = stuckAcross([{ id: "p", name: "P", goals: [goal("a", { status: "done", untriedTests: 2 }), goal("b", { status: "dropped", staleClaim: true })] }]);
    expect(count).toBe(0);
  });

  it("leaves out questions when Talking with your AI is switched off", () => {
    const projects = [{ id: "p", name: "P", goals: [goal("a", { openQuestions: 2 })] }];
    expect(stuckAcross(projects).count).toBe(1);
    expect(stuckAcross(projects, { questions: false }).count).toBe(0);
  });

  it("does not blame a goal that is not really blocked", () => {
    expect(stuckAcross([{ id: "p", name: "P", goals: [goal("a", { blocked: false, blockedOn: ["x"] })] }]).count).toBe(0);
  });
});

describe("stuckWords", () => {
  it("says how much is stuck, in plain words", () => {
    expect(stuckWords({ count: 0, groups: [] })).toBe("Nothing is stuck");
    expect(stuckWords({ count: 1, groups: [{ projectId: "p", projectName: "P", items: [] }] })).toBe("1 thing is stuck in 1 project");
    expect(stuckWords({ count: 5, groups: [{ projectId: "p", projectName: "P", items: [] }, { projectId: "q", projectName: "Q", items: [] }] })).toBe("5 things are stuck across 2 projects");
  });
});
