import { existsSync, openSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lockFile, withLock, withLockAsync } from "../src/lock.js";
import { tempDir } from "./tmp.js";

const fail = (code: string) => Object.assign(new Error(code), { code });

describe("withLock on a busy file system", () => {
  it("keeps trying when Windows says the hold file is in use (EPERM, EBUSY, EACCES), and holds it while the body runs", () => {
    const root = tempDir();
    const dir = tempDir();
    const codes = ["EPERM", "EBUSY", "EACCES"];
    let tries = 0;
    const open = (file: string, flags: string) => {
      tries++;
      const code = codes.shift();
      if (code) throw fail(code);
      return openSync(file, flags);
    };
    const held = withLock(root, () => existsSync(lockFile(root, dir)), { dir, open });
    expect(held).toBe(true);
    expect(tries).toBe(4);
    expect(existsSync(lockFile(root, dir))).toBe(false);
  });

  it("says the plan is busy, and does not run the body, when the hold file stays in use", () => {
    const root = tempDir();
    let ran = false;
    const open = () => {
      throw fail("EPERM");
    };
    expect(() => withLock(root, () => (ran = true), { dir: tempDir(), open, timeoutMs: 60 })).toThrow(/is busy/);
    expect(ran).toBe(false);
  });

  it("still runs the body when the temp folder is missing", () => {
    const root = tempDir();
    const open = () => {
      throw fail("ENOENT");
    };
    expect(withLock(root, () => "ran", { dir: tempDir(), open })).toBe("ran");
  });
});

describe("taking over a stale hold", () => {
  it("does not remove a fresh hold another process took in the meantime", () => {
    const root = tempDir();
    const dir = tempDir();
    const file = lockFile(root, dir);
    writeFileSync(file, "999999 gone");
    // While this process judges the old hold stale, another process takes it over with a fresh one.
    const isAlive = (pid: number) => {
      if (pid === 999999) {
        writeFileSync(file, `${process.pid + 1} fresh`);
        return false;
      }
      return true;
    };
    expect(() => withLock(root, () => "ran", { dir, isAlive, timeoutMs: 80 })).toThrow(/is busy/);
    expect(readFileSync(file, "utf8")).toBe(`${process.pid + 1} fresh`);
  });

  it("takes over a stale hold and leaves nothing behind", () => {
    const root = tempDir();
    const dir = tempDir();
    writeFileSync(lockFile(root, dir), "999999 gone");
    expect(withLock(root, () => "ran", { dir, isAlive: (pid) => pid !== 999999 })).toBe("ran");
    expect(existsSync(lockFile(root, dir))).toBe(false);
  });
});

describe("a hold whose owner is still running", () => {
  const ago = (file: string, ms: number) => utimesSync(file, new Date(Date.now() - ms), new Date(Date.now() - ms));

  it("is not taken over just because its file is older than 15 seconds", () => {
    const root = tempDir();
    const dir = tempDir();
    const file = lockFile(root, dir);
    writeFileSync(file, "4242 slow-save");
    ago(file, 60_000);
    expect(() => withLock(root, () => "ran", { dir, isAlive: () => true, timeoutMs: 80 })).toThrow(/is busy/);
    expect(readFileSync(file, "utf8")).toBe("4242 slow-save");
  });

  it("is taken over once it has not been refreshed for a long time (a hung process, or its number reused)", () => {
    const root = tempDir();
    const dir = tempDir();
    const file = lockFile(root, dir);
    writeFileSync(file, "4242 hung");
    ago(file, 5000);
    expect(withLock(root, () => "ran", { dir, isAlive: () => true, staleMs: 1000 })).toBe("ran");
  });

  it("is refreshed while an async body runs, so a slow save keeps it", async () => {
    const root = tempDir();
    const dir = tempDir();
    const file = lockFile(root, dir);
    const seen: number[] = [];
    await withLockAsync(
      root,
      async () => {
        ago(file, 10_000);
        seen.push(statSync(file).mtimeMs);
        await new Promise((r) => setTimeout(r, 150));
        seen.push(statSync(file).mtimeMs);
      },
      { dir, refreshMs: 20 },
    );
    expect(seen[1]! - seen[0]!).toBeGreaterThan(5000);
    expect(existsSync(file)).toBe(false);
  });
});

describe("taking turns inside one process", () => {
  it("runs two async bodies one after the other, never at once", async () => {
    const root = tempDir();
    const dir = tempDir();
    let inside = 0;
    let most = 0;
    const order: string[] = [];
    const body = (name: string) => async () => {
      inside++;
      most = Math.max(most, inside);
      order.push(`${name} in`);
      await new Promise((r) => setTimeout(r, 40));
      order.push(`${name} out`);
      inside--;
      return name;
    };
    const got = await Promise.all([withLockAsync(root, body("a"), { dir }), withLockAsync(root, body("b"), { dir })]);
    expect(got).toEqual(["a", "b"]);
    expect(most).toBe(1);
    expect(order).toEqual(["a in", "a out", "b in", "b out"]);
  });

  it("lets a body take the same hold again (a tool that calls another) without waiting for itself", async () => {
    const root = tempDir();
    const dir = tempDir();
    const got = await withLockAsync(
      root,
      async () => {
        await new Promise((r) => setTimeout(r, 5));
        const inner = await withLockAsync(root, () => "inner", { dir, timeoutMs: 100 });
        return `${inner} ${withLock(root, () => "sync", { dir, timeoutMs: 100 })}`;
      },
      { dir },
    );
    expect(got).toBe("inner sync");
  });

  it("says the plan is busy at once when a blocking call meets an async body of its own process", async () => {
    const root = tempDir();
    const dir = tempDir();
    let release!: () => void;
    const holding = withLockAsync(root, () => new Promise<void>((r) => (release = r)), { dir });
    await new Promise((r) => setTimeout(r, 5));
    const started = Date.now();
    expect(() => withLock(root, () => "ran", { dir, timeoutMs: 5000 })).toThrow(/is busy/);
    expect(Date.now() - started).toBeLessThan(1000);
    release();
    await holding;
    expect(withLock(root, () => "ran", { dir })).toBe("ran");
  });

  it("does not count work a body left behind as holding the plan after the body ended", async () => {
    const root = tempDir();
    const dir = tempDir();
    let later!: Promise<boolean>;
    await withLockAsync(
      root,
      () => {
        later = new Promise((r) => setTimeout(() => r(withLockAsync(root, () => existsSync(lockFile(root, dir)), { dir })), 30));
      },
      { dir },
    );
    expect(await later).toBe(true);
  });
});
