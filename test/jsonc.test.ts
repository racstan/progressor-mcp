import { describe, expect, it } from "vitest";
import { jsoncSet, stripJsonComments } from "../src/jsonc.js";

const parse = (s: string) => JSON.parse(stripJsonComments(s));

describe("editing a JSON file with comments", () => {
  it("replaces a value and keeps every comment", () => {
    const raw = '{\n  // my hooks\n  "hooks": {\n    "Stop": [1] // old\n  },\n  /* theme */ "theme": "dark",\n}\n';
    const out = jsoncSet(raw, ["hooks", "Stop"], [2]);
    expect(out).toContain("// my hooks");
    expect(out).toContain("// old");
    expect(out).toContain("/* theme */");
    expect(parse(out)).toEqual({ hooks: { Stop: [2] }, theme: "dark" });
  });

  it("adds a property to a nested object, and a whole nested path that is missing", () => {
    const raw = '{\n  // keep\n  "theme": "dark"\n}\n';
    const out = jsoncSet(raw, ["hooks", "Stop"], [{ hooks: [{ type: "command", command: "x" }] }]);
    expect(out).toContain("// keep");
    expect(parse(out)).toEqual({ theme: "dark", hooks: { Stop: [{ hooks: [{ type: "command", command: "x" }] }] } });
    const more = jsoncSet(out, ["hooks", "Start"], ["a"]);
    expect(parse(more).hooks).toEqual({ Stop: [{ hooks: [{ type: "command", command: "x" }] }], Start: ["a"] });
  });

  it("adds after a trailing comma", () => {
    const out = jsoncSet('{\n  "a": 1,\n}\n', ["b"], 2);
    expect(parse(out)).toEqual({ a: 1, b: 2 });
  });

  it("removes a property, in the middle, last, or only", () => {
    const raw = '{\n  // a\n  "a": 1,\n  "b": [1, 2], // b\n  "c": "x // not a comment"\n}\n';
    expect(parse(jsoncSet(raw, ["b"], undefined))).toEqual({ a: 1, c: "x // not a comment" });
    const last = jsoncSet(raw, ["c"], undefined);
    expect(parse(last)).toEqual({ a: 1, b: [1, 2] });
    expect(last).toContain("// a");
    expect(parse(jsoncSet('{ "a": 1 }', ["a"], undefined))).toEqual({});
  });

  it("leaves the text alone when removing what is not there", () => {
    const raw = '{ // x\n "a": 1 }';
    expect(jsoncSet(raw, ["z"], undefined)).toBe(raw);
    expect(jsoncSet(raw, ["z", "y"], undefined)).toBe(raw);
  });

  it("starts from an empty file", () => {
    expect(JSON.parse(jsoncSet("", ["a", "b"], 1))).toEqual({ a: { b: 1 } });
  });
});

describe("an object holding only comments", () => {
  it("keeps them when a property is added", () => {
    const out = jsoncSet("{\n  // mine\n}\n", ["a"], 1);
    expect(out).toContain("// mine");
    expect(parse(out)).toEqual({ a: 1 });
  });
});
