// A tool whose inputs grow while a feature is on (features.ts). The switch is read each time the tools are
// listed or a call is checked, so turning it on or off needs no restart, and while it is off the tool is
// listed and checked exactly as it was without the feature.
import { type FeatureId, featureOn } from "../features.js";
import type { Project } from "../project.js";
import { readSettings } from "../settings.js";

/** Whether every one of these features is on for the project. */
export const featuresOn = (project: Project, settingsFile: string, ...ids: FeatureId[]) => (): boolean => {
  try {
    const { features } = readSettings(settingsFile, project.root);
    return ids.every((id) => featureOn(features, id));
  } catch {
    return false;
  }
};

/** Gives a registered tool another input schema (and description) while `on` says so. */
export function switched(tool: object, on: () => boolean, extended: () => unknown, description?: string): void {
  const plain = tool as { description?: string; inputSchema?: unknown };
  const before = { description: plain.description, inputSchema: plain.inputSchema };
  let schema: unknown;
  Object.defineProperties(tool, {
    description: { get: () => (description && on() ? description : before.description), enumerable: true, configurable: true },
    inputSchema: { get: () => (on() ? (schema ??= extended()) : before.inputSchema), enumerable: true, configurable: true },
  });
}
