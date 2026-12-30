// The page's look goes along to a new port (carryLook.ts).
import { expect, it } from "vitest";
import { lookNow, movedAddress, takeLook } from "../src/ui/carryLook.js";

const storage = (init: Record<string, string>) => {
  const s = { ...init } as Record<string, string>;
  Object.defineProperty(s, "getItem", { value: (k: string) => s[k] ?? null });
  Object.defineProperty(s, "setItem", { value: (k: string, v: string) => void (s[k] = v) });
  return s as unknown as Storage & Record<string, string>;
};

it("hands over Progressor's own keys and opens the same page on the new port", async () => {
  expect(lookNow(storage({ "progressor.theme": "dark", token: "x" }))).toEqual({ "progressor.theme": "dark" });
  const there = movedAddress("http://localhost:4747/?project=a#/settings/advanced", 25000);
  expect(there).toBe("http://localhost:25000/?project=a&moved=#/settings/advanced");
  const s = storage({});
  let opened = "";
  expect(await takeLook({ href: there, replace: (u) => void (opened = u) }, s, async () => ({ "progressor.theme": "dark", other: "no" }))).toBe(true);
  expect(opened).toBe("http://localhost:25000/?project=a#/settings/advanced");
  expect({ ...s }).toEqual({ "progressor.theme": "dark" });
  expect(await takeLook({ href: opened, replace: () => undefined }, s)).toBe(false);
});
