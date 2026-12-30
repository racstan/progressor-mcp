// The port kept on this computer (port.ts): 4747 where Progressor already was, a new one elsewhere.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PORT, chosenPort, forcedPort, keptPort, portProblem, savePort, savedPort } from "../src/port.js";
import { tempDir } from "./tmp.js";

const NEW = 23682;

describe("the port", () => {
  it("is the new default on a computer new to Progressor, and stays that once it has projects", () => {
    const dir = join(tempDir(), "new");
    expect(DEFAULT_PORT).toBe(NEW);
    expect(keptPort(dir)).toBe(NEW);
    writeFileSync(join(dir, "projects.json"), "{}");
    expect(keptPort(dir)).toBe(NEW);
    expect(readFileSync(join(dir, "port"), "utf8")).toBe(`${NEW}\n`);
  });

  it.each(["projects.json", "daemon.json", "settings.json"])("stays 4747 where an older Progressor left %s", (file) => {
    const dir = tempDir();
    writeFileSync(join(dir, file), "{}");
    expect(keptPort(dir)).toBe(4747);
  });

  it("stays the one an older Progressor was set up on", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "daemon.json"), JSON.stringify({ cli: "x", port: 5055 }));
    expect(keptPort(dir)).toBe(5055);
  });

  it("is the saved one, unless PROGRESSOR_PORT names another", () => {
    const dir = tempDir();
    savePort(dir, 25000);
    expect(savedPort(dir)).toBe(25000);
    expect(chosenPort({}, dir)).toBe(25000);
    expect(chosenPort({ PROGRESSOR_PORT: "4800" }, dir)).toBe(4800);
    // set by the launcher from the saved port: no choice of the person's
    expect(forcedPort({ PROGRESSOR_PORT: "4800", PROGRESSOR_PORT_SAVED: "1" })).toBeUndefined();
    expect(chosenPort({ PROGRESSOR_PORT: "oops" }, dir)).toBe(25000);
  });

  it("is chosen again when the file is damaged", () => {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "port"), "what");
    expect(savedPort(dir)).toBeUndefined();
    expect(keptPort(dir)).toBe(NEW);
  });

  it("must be one a browser opens and an ordinary user may use", () => {
    expect(portProblem(NEW)).toBeUndefined();
    for (const bad of [80, 70000, 1.5, "25000", undefined, Number.NaN]) expect(portProblem(bad)).toMatch(/1024 to 65535/);
    expect(portProblem(6000)).toMatch(/Browsers don't open/);
  });
});
