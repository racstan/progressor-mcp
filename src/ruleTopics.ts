// Rules by topic (features.ts "rulesByTopic", which needs Tagged notes): a rule with tags is left out of
// the start of a chat and get_status, which name its topics in one line instead; find_notes opens a
// topic. Hard rules and rules without tags are always shown in full, and a subagent's brief has every rule.
import { type FeatureSwitches, featureOn } from "./features.js";

export const topicsOn = (switches: Partial<FeatureSwitches> | undefined): boolean => featureOn(switches, "taggedNotes") && featureOn(switches, "rulesByTopic");

interface TopicRule {
  hard: boolean;
  tags?: string[];
}

/** The rules shown in full: all of them while rules by topic is off. */
export const inFull = <T extends TopicRule>(rules: T[], topics: boolean): T[] => (topics ? rules.filter((r) => r.hard || !r.tags?.length) : rules);

/** The one line naming the topics of the rules not shown, and how many each has. */
export function topicLine(rules: TopicRule[], topics: boolean): string | undefined {
  if (!topics) return undefined;
  const counts = new Map<string, number>();
  for (const r of rules) if (!r.hard) for (const t of r.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  if (counts.size === 0) return undefined;
  const said = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => `${t} (${n})`);
  return `Rules by topic, not shown here: ${said.join(", ")}. Open a topic with find_notes before that kind of work.`;
}
