// The shared process collects garbage once after a burst of requests (memory rule s11).
import { getHeapStatistics } from "node:v8";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectGarbage, collectWhenQuiet, growthGuard, releaseMemory } from "../src/gcTrim.js";

describe("collectWhenQuiet", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("collects once, a while after the last of a burst of calls", () => {
    const collect = vi.fn();
    const quiet = collectWhenQuiet(1000, collect);
    quiet.touch();
    vi.advanceTimersByTime(600);
    quiet.touch();
    vi.advanceTimersByTime(600);
    expect(collect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(collect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("does not collect after stop", () => {
    const collect = vi.fn();
    const quiet = collectWhenQuiet(1000, collect);
    quiet.touch();
    quiet.stop();
    vi.advanceTimersByTime(5000);
    expect(collect).not.toHaveBeenCalled();
  });
});

describe("collectGarbage", () => {
  it("runs without error", () => {
    expect(() => collectGarbage()).not.toThrow();
  });

  it("gives the memory of a burst back to the computer, not only to V8", () => {
    let burst: unknown[] | undefined = Array.from({ length: 400_000 }, (_, i) => ({ i }));
    const during = getHeapStatistics().total_heap_size;
    expect(burst).toHaveLength(400_000);
    burst = undefined;
    releaseMemory();
    expect(getHeapStatistics().total_heap_size).toBeLessThan(during - 8 * 1024 * 1024);
  });
});

describe("growthGuard", () => {
  it("collects only once the heap has grown by the limit, then starts counting again from what is left", () => {
    let heap = 10;
    const collect = vi.fn(() => {
      heap = 11; // what is alive after a collection
    });
    const guard = growthGuard(5, () => heap, collect);
    heap = 14;
    expect(guard.check()).toBe(false);
    heap = 15;
    expect(guard.check()).toBe(true);
    expect(collect).toHaveBeenCalledTimes(1);
    heap = 15;
    expect(guard.check()).toBe(false);
    heap = 16;
    expect(guard.check()).toBe(true);
    expect(collect).toHaveBeenCalledTimes(2);
  });
});
