// When a goal is finished, the AI is asked to draft milestones and risks if the project has none or none
// left in use, so every project gets them without the Developer asking (s8). Kept pure for tests.

export interface UpkeepFacts {
  /** Milestones on the plan, dropped ones included. */
  milestones: number;
  /** Open milestones not reached yet: the ones still being worked towards. */
  milestonesAhead: number;
  /** Risks on the list, closed ones included. */
  risks: number;
  /** Risks still open or reduced (not closed). */
  risksOpen: number;
}

/** The line complete_goal adds, or "" when milestones and risks are both in use. */
export function upkeepAtFinish(f: UpkeepFacts): string {
  const asks: string[] = [];
  if (f.milestones === 0)
    asks.push("This project has no milestones yet: draft 2 to 5 now (save_milestone with a title, why it matters, a target date and the goals under it).");
  else if (f.milestonesAhead === 0) asks.push("Every milestone is reached or dropped: plan the next milestone now (save_milestone) with the goals that lead to it.");
  if (f.risks === 0) asks.push("This project has no risks list yet: add the risks you see now (save_risk: what could go wrong, how likely, how bad, what would reduce it).");
  else if (f.risksOpen === 0) asks.push("Every risk is closed: look again for what could go wrong next and add it with save_risk.");
  return asks.length > 0 ? ` ${asks.join(" ")} Nobody has to ask.` : "";
}
