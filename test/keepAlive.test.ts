import { describe, expect, it } from "vitest";
import { KEEP_ALIVE_MS, createServer } from "../src/dashboard/http.js";

describe("the dashboard's HTTP servers", () => {
  it("keep idle connections open longer than AI apps' clients do, so a reused socket is not reset", () => {
    const s = createServer();
    expect(s.keepAliveTimeout).toBe(KEEP_ALIVE_MS);
    expect(KEEP_ALIVE_MS).toBeGreaterThan(60_000);
    expect(s.headersTimeout).toBeGreaterThan(s.keepAliveTimeout);
  });
});
