// How many tokens each tool costs an AI app (toolSizes.ts), and a budget for all of them together,
// so the tool descriptions don't quietly grow back after the trim.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { Project } from "../src/project.js";
import { createServer } from "../src/server.js";
import { toolSizes, sizeTable } from "../src/toolSizes.js";
import { tempDir } from "./tmp.js";

describe("toolSizes", () => {
  it("counts about four characters a token, for the description and the input schema, biggest first", () => {
    const sizes = toolSizes([
      { name: "small", description: "abcd", inputSchema: {} },
      { name: "big", description: "a".repeat(40), inputSchema: { type: "object" } },
      { name: "none", inputSchema: {} },
    ]);
    expect(sizes.tools.map((t) => t.name)).toEqual(["big", "small", "none"]);
    expect(sizes.tools[0]).toEqual({ name: "big", description: 10, schema: 5, total: 15 });
    expect(sizes.tools[2]).toEqual({ name: "none", description: 0, schema: 1, total: 1 });
    expect(sizes.total).toBe(15 + 2 + 1);
  });

  it("prints a table with a total line", () => {
    const text = sizeTable(toolSizes([{ name: "a_tool", description: "abcdefgh", inputSchema: {} }]));
    expect(text).toMatch(/a_tool\s+2\s+1\s+3/);
    expect(text).toMatch(/total \(1 tools\)\s+2\s+1\s+3/);
  });
});

async function listed() {
  const root = tempDir("progressor-sizes-");
  const project = new Project({ root, session: { id: "s", pid: process.pid }, isAlive: (p) => p === process.pid });
  const server = createServer(project, { registryFile: `${tempDir("progressor-reg-")}/projects.json` });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  return (await client.listTools()).tools;
}

describe("Progressor's own tools", () => {
  it("stay within the token budget", async () => {
    expect(toolSizes(await listed()).total).toBeLessThanOrEqual(BUDGET);
  });

  it("leave out the JSON Schema version line, which tells the AI nothing", async () => {
    for (const t of await listed()) {
      expect(t.inputSchema, t.name).not.toHaveProperty("$schema");
      if (t.outputSchema) expect(t.outputSchema, t.name).not.toHaveProperty("$schema");
    }
  });
});

/** Set after the trim (lighter-tools), lowered after p-mcp-hygiene: raise it only for a new tool, not for longer wording. */
const BUDGET = 9660; // + restore_code (restore points), + import_plan (100), + check on complete_goal and update_goal (60; a field, not a tool)
