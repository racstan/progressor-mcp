// What Settings › Advanced lists as running: the real processes, each with the AI chats connected to it.
// A chat connected by address runs inside the shared process, so it is no process of its own; the app
// connectors are counted in "Memory in use" and not listed.

interface Running {
  pid: number;
  kind: "session" | "dashboard" | "background" | "relay";
  shared?: boolean;
}

export function runningList<S extends Running>(servers: readonly S[]): { process: S; chats: S[] }[] {
  return servers
    .filter((s) => !s.shared && s.kind !== "relay")
    .sort((a, b) => Number(b.kind === "background") - Number(a.kind === "background"))
    .map((process) => ({ process, chats: servers.filter((s) => s.shared && s.pid === process.pid) }));
}
