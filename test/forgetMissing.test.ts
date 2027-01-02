import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forgetMissingProjects, registerProject, registeredRoots } from "../src/dashboard/registry.js";
import { tempDir } from "./tmp.js";

function registryWith(...names: string[]) {
  const registry = join(tempDir("progressor-reg-"), "projects.json");
  const base = tempDir("progressor-base-");
  const roots = names.map((n) => join(base, n));
  for (const r of roots) {
    mkdirSync(join(r, ".progressor"), { recursive: true });
    registerProject(r, registry);
  }
  return { registry, base, roots };
}

describe("forgetting project folders that are gone", () => {
  it("drops a folder that no longer exists and keeps the rest", () => {
    const { registry, roots } = registryWith("kept", "gone");
    rmSync(roots[1]!, { recursive: true });
    expect(forgetMissingProjects(registry)).toBe(1);
    expect(registeredRoots(registry)).toEqual([roots[0]]);
  });

  it("keeps a folder that is there without a plan, and writes nothing when nothing is gone", () => {
    const { registry, roots } = registryWith("a");
    rmSync(join(roots[0]!, ".progressor"), { recursive: true });
    const before = readFileSync(registry, "utf8");
    expect(forgetMissingProjects(registry)).toBe(0);
    expect(readFileSync(registry, "utf8")).toBe(before);
  });

  it("keeps folders on a drive that is not connected now", () => {
    const { registry, roots } = registryWith("a");
    const away = process.platform === "win32" ? ["Q:\\work\\app", "\\\\no-such-host\\share\\app"] : ["/mnt/usb-not-here/app", "/media/me/stick/app", "/Volumes/Stick/app"];
    const data = JSON.parse(readFileSync(registry, "utf8"));
    data.projects.push(...away.filter((r) => !existsSync(r)).map((root, i) => ({ id: `away-${i}`, name: "app", root })));
    writeFileSync(registry, JSON.stringify(data));
    expect(forgetMissingProjects(registry, (p) => p === roots[0])).toBe(0);
    expect(registeredRoots(registry)).toHaveLength(1 + away.length);
  });
});
