// A browser keeps the theme and other choices per address, so a page that moves to a new port would
// forget them. The old page hands them to the server with the change (changePort), opens the new
// address with ?moved, and the new page takes them from there before it shows anything.

/** Everything Progressor's page keeps in this browser. */
export const lookNow = (storage: Storage): Record<string, string> =>
  Object.fromEntries(Object.keys(storage).filter((k) => k.startsWith("progressor.")).map((k) => [k, storage.getItem(k) ?? ""]));

/** The page's address on another port, marked so it picks its look up. */
export function movedAddress(href: string, port: number): string {
  const url = new URL(href);
  url.port = String(port);
  url.searchParams.set("moved", "");
  return url.href;
}

/** On a page opened with ?moved: stores the look handed over, and opens the plain address. True while that happens. */
export async function takeLook(
  loc: { href: string; replace(url: string): void },
  storage: Storage,
  ask: (path: string) => Promise<Record<string, string>> = async (path) => (await fetch(path, { cache: "no-store" })).json() as Promise<Record<string, string>>,
): Promise<boolean> {
  const url = new URL(loc.href);
  if (!url.searchParams.has("moved")) return false;
  try {
    for (const [k, v] of Object.entries(await ask("/api/port/look"))) if (k.startsWith("progressor.")) storage.setItem(k, v);
  } catch {
    // the usual look, then
  }
  url.searchParams.delete("moved");
  loc.replace(url.href);
  return true;
}
