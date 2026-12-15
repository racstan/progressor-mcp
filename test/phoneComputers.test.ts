// The phone app's list of paired computers (apps/desktop/ui/computers.js): reading a pasted or scanned
// link, remembering several computers by name, and never showing the sign-in key.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const file = pathToFileURL(resolve("apps/desktop/ui/computers.js")).href;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m: any = await import(/* @vite-ignore */ file);

const home = "http://192.168.1.20:4747/pair?key=SECRETKEY";
const tail = "https://desk.tail1234.ts.net/pair?key=SECRETKEY";

describe("parseLink", () => {
  it("takes a sign-in link and tidies it", () => {
    const r = m.parseLink(`  ${home}  `);
    expect(r.ok).toBe(true);
    expect(r.link).toBe(home);
    expect(r.name).toBe("192.168.1.20");
  });
  it("finds the link inside pasted text", () => {
    expect(m.parseLink(`Open this: ${tail} please`).link).toBe(tail);
  });
  it("names a computer by the first part of its name", () => {
    expect(m.parseLink(tail).name).toBe("desk");
    expect(m.parseLink("http://DESK-PC.local:4747/").name).toBe("desk-pc");
  });
  it("refuses anything that is not a web address", () => {
    for (const bad of ["", "hello", "file:///etc/passwd", "javascript:alert(1)", "ftp://x/y", "http://"]) expect(m.parseLink(bad).ok).toBe(false);
  });
  it("says what is wrong in plain words", () => {
    expect(m.parseLink("hello").error).toMatch(/link/i);
  });
});

describe("the list of computers", () => {
  it("adds a computer and remembers it as the last one", () => {
    const s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    expect(s.computers).toHaveLength(1);
    expect(s.computers[0].links).toEqual([home]);
    expect(s.last).toBe(s.computers[0].id);
  });
  it("adds a second address to a computer of the same name", () => {
    let s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    s = m.addComputer(s, { name: "desk", link: tail });
    expect(s.computers).toHaveLength(1);
    expect(s.computers[0].links).toEqual([home, tail]);
  });
  it("replaces a link to the same address, as a new code gives a new link", () => {
    let s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    s = m.addComputer(s, { name: "Desk", link: "http://192.168.1.20:4747/pair?key=NEWKEY" });
    expect(s.computers[0].links).toEqual(["http://192.168.1.20:4747/pair?key=NEWKEY"]);
  });
  it("keeps computers of different names apart", () => {
    let s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    s = m.addComputer(s, { name: "Laptop", link: "http://192.168.1.30:4747/pair?key=K2" });
    expect(s.computers.map((c: { name: string }) => c.name)).toEqual(["Desk", "Laptop"]);
    expect(s.last).toBe(s.computers[1].id);
  });
  it("renames and removes, and moves last off a removed computer", () => {
    let s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    const id = s.computers[0].id;
    s = m.renameComputer(s, id, "Office PC");
    expect(s.computers[0].name).toBe("Office PC");
    s = m.removeComputer(s, id);
    expect(s.computers).toEqual([]);
    expect(s.last).toBeNull();
  });
  it("tries the address that worked last first", () => {
    let s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    s = m.addComputer(s, { name: "Desk", link: tail });
    s = m.markWorking(s, s.computers[0].id, tail);
    expect(m.orderedLinks(s.computers[0])).toEqual([tail, home]);
  });
});

describe("what is shown to a person", () => {
  it("shows an address without the sign-in key", () => {
    expect(m.shownAddress(home)).toBe("192.168.1.20:4747");
    expect(m.shownAddress(tail)).toBe("desk.tail1234.ts.net");
    expect(m.shownAddress(home)).not.toContain("SECRET");
  });
  it("says which network an address is on", () => {
    expect(m.networkKind(home)).toBe("home network");
    expect(m.networkKind("http://100.101.102.103:4747/")).toBe("Tailscale");
    expect(m.networkKind(tail)).toBe("Tailscale");
  });
});

describe("saving", () => {
  it("survives a round trip through text, and a broken save gives an empty list", () => {
    const s = m.addComputer(m.emptyStore(), { name: "Desk", link: home });
    expect(m.loadStore(m.saveStore(s))).toEqual(s);
    expect(m.loadStore("not json")).toEqual(m.emptyStore());
    expect(m.loadStore(null)).toEqual(m.emptyStore());
    expect(m.loadStore(JSON.stringify({ computers: [{ nonsense: 1 }, { id: "a", name: "Desk", links: ["file:///x", home] }], last: "zzz" })).computers[0].links).toEqual([home]);
  });
});

describe("cameraState", () => {
  it("reads the camera's state from the scanner plugin's reply", () => {
    expect(m.cameraState({ camera: "granted" })).toBe("granted");
    expect(m.cameraState({ camera: "prompt" })).toBe("prompt");
    expect(m.cameraState("denied")).toBe("denied");
    expect(m.cameraState(undefined)).toBe("denied");
  });
});
