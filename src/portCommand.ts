// `progressor-mcp port`: shows the port Progressor answers on, or changes it (port.ts). A running Progressor
// notices within a few seconds and goes on answering on the old one while anything connects there (http.ts).
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "node:net";
import { type Places, type Use, moveAddresses, otherUses } from "./addresses.js";
import { defaultRegistryFile, listProjects, pathKey } from "./dashboard/registry.js";
import { chosenPort, forcedPort, portProblem, savePort } from "./port.js";

const USAGE = `Usage: progressor-mcp port [number] [--move]

Shows or changes the port Progressor answers on: the dashboard and every AI app's connection.
  port          show the address, and what still connects to another port
  port 25000    use port 25000 from now on; a running Progressor moves there by itself
  port --move   put the new address in the settings of your AI apps and projects
AI apps set up with the old address keep working: Progressor answers there too, until you use --move.`;

const free = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const s = createServer();
    s.once("error", () => done(false));
    s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
  });

export function usesText(uses: Use[]): string {
  return [...new Set(uses.map((u) => u.port))]
    .map((port) => `Still connecting to port ${port}: ${[...new Set(uses.filter((u) => u.port === port).map((u) => u.where))].join(", ")}.`)
    .join("\n");
}

export async function runPortCommand(args: string[], registryFile = defaultRegistryFile(), log: (text: string) => void = console.log): Promise<number> {
  const move = args.includes("--move");
  const [wanted, ...more] = args.filter((a) => a !== "--move");
  if (wanted === "--help" || wanted === "-h") {
    log(USAGE);
    return 0;
  }
  if (more.length > 0 || (wanted !== undefined && !/^\d+$/.test(wanted))) {
    log(USAGE);
    return 1;
  }
  const own = pathKey(registryFile) === pathKey(join(homedir(), ".progressor", "projects.json"));
  const places: Places = { projects: listProjects(registryFile), home: own ? homedir() : undefined };
  const now = chosenPort();
  let port = now;
  if (wanted !== undefined && Number(wanted) !== now) {
    port = Number(wanted);
    const problem = portProblem(port) ?? (forcedPort() ? "PROGRESSOR_PORT sets the port here. Change or remove it instead." : undefined);
    // one Progressor already answers on for old addresses is its own to go back to
    const taken = !problem && !(await free(port)) && !otherUses(places, now).some((u) => u.port === port);
    if (problem || taken) {
      log(problem ?? `Port ${port} is used by another program on this computer. Pick another.`);
      return 1;
    }
    savePort(dirname(registryFile), port);
    log(`Progressor now uses port ${port}: the dashboard is at http://localhost:${port}/ (if it is running, give it a few seconds).`);
  } else log(`Progressor uses port ${port}: the dashboard is at http://localhost:${port}/ and AI apps connect to http://localhost:${port}/mcp`);
  if (move) {
    const { moved, failed } = await moveAddresses(places, port);
    log(moved > 0 ? `Put the new address in ${moved} ${moved === 1 ? "place" : "places"}. AI apps use it from their next start.` : "Nothing had to be moved.");
    for (const f of failed) log(`Couldn't move ${f}`);
    return failed.length > 0 ? 1 : 0;
  }
  const uses = otherUses(places, port);
  if (uses.length > 0) log(`${usesText(uses)}\nThat keeps working: Progressor answers there too. To move them: progressor-mcp port --move`);
  return 0;
}
