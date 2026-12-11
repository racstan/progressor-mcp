// Prints each tool's description and input schema size in tokens (about four characters a token),
// biggest first, from the built server. Run `npm run build` first, then `node scripts/tool-sizes.mjs`.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Project } from "../dist/project.js";
import { createServer } from "../dist/server.js";
import { sizeTable, toolSizes } from "../dist/toolSizes.js";

process.env.VITEST = "1"; // no pull-request polling or other network while listing
const root = mkdtempSync(join(tmpdir(), "progressor-sizes-"));
const project = new Project({ root, session: { id: "sizes", pid: process.pid }, isAlive: (p) => p === process.pid });
const server = createServer(project, { registryFile: join(mkdtempSync(join(tmpdir(), "progressor-reg-")), "projects.json") });
const [a, b] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: "tool-sizes", version: "0" });
await Promise.all([server.connect(b), client.connect(a)]);
const { tools } = await client.listTools();
console.log(sizeTable(toolSizes(tools)));
await client.close();
process.exit(0);
