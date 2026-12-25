// Garbage collection on request (memory rule s11). V8 lets the heap grow well past what is alive
// before it collects, and a small server keeps that committed memory. So the shared process collects
// once when it goes quiet after a burst (a page of the dashboard loading, a search), and the
// first scan of gigabytes of logs collects as it reads. Nothing is changed unless a collection is asked for.
import { runInNewContext } from "node:vm";
import { getHeapStatistics, setFlagsFromString } from "node:v8";

type Collector = (options?: { type: string; flavor: string; execution: string }) => void;
let collector: Collector | undefined | null = null;

/** A garbage collection now, if this node can do one; set up on first use, so no V8 flag changes until then. */
export const collectGarbage = (): void => ready()?.();

/**
 * A collection that also gives freed memory back to the computer. After a normal one V8 keeps the pages
 * it freed for later (they show in no heap number): 60 MB stayed 60 where this one left 48, in about
 * 50 ms (4 chats, 190 goals each, 2026-12-25). For quiet moments only.
 */
export const releaseMemory = (): void => ready()?.({ type: "major", flavor: "last-resort", execution: "sync" });

function ready(): Collector | undefined {
  if (collector === null) {
    try {
      setFlagsFromString("--expose-gc");
      collector = runInNewContext("gc") as Collector;
    } catch {
      collector = undefined;
    }
  }
  return collector;
}

/**
 * Collects once, `quietMs` after the last call: a burst of calls leads to one collection, after the
 * burst. Returns the function to call on every request, and one to cancel the pending collection.
 */
export function collectWhenQuiet(quietMs: number, collect: () => void = releaseMemory): { touch: () => void; stop: () => void } {
  let timer: NodeJS.Timeout | undefined;
  return {
    touch: () => {
      clearTimeout(timer);
      timer = setTimeout(collect, quietMs);
      timer.unref();
    },
    stop: () => clearTimeout(timer),
  };
}

/**
 * Collects when the heap has grown by `limitBytes` since the last collection (or since it was made):
 * called between units of work (one project, one request), so a long job never lets V8 pile up
 * garbage for the whole run. The small young generation (daemon.ts) pushes work that lives a little
 * while straight into the old one, where only a full collection takes it.
 */
export function growthGuard(
  limitBytes: number,
  used: () => number = () => getHeapStatistics().used_heap_size,
  collect: () => void = collectGarbage,
): { check: () => boolean } {
  let baseline = used();
  return {
    check: () => {
      if (used() - baseline < limitBytes) return false;
      collect();
      baseline = used();
      return true;
    },
  };
}
