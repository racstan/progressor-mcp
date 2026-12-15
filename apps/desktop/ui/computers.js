// The phone app's list of paired computers. Pure logic with no page in it, so the tests can run it
// (test/phoneComputers.test.ts); phone.html uses it to scan, paste, remember and switch.
// A computer has a name and one or more sign-in links (the home network's, Tailscale's). A link holds the
// sign-in key, so it is kept in the app only and never shown: shownAddress() leaves the key out.

export const emptyStore = () => ({ computers: [], last: null });

/** The first web address in some text, or what is wrong. */
export function parseLink(text) {
  const found = String(text ?? "").match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return { ok: false, error: "That is not a link. Paste the sign-in link from Settings > Phone and network, or scan its QR code." };
  let url;
  try {
    url = new URL(found[0]);
  } catch {
    return { ok: false, error: "That link is not valid. Paste the sign-in link from Settings > Phone and network." };
  }
  if (!url.hostname) return { ok: false, error: "That link has no address. Paste the sign-in link from Settings > Phone and network." };
  return { ok: true, link: url.href === found[0] || url.href === found[0] + "/" ? found[0] : url.href, name: defaultName(url.hostname) };
}

/** A name for a computer from its address: "desk" from desk.tail1234.ts.net, the address itself for an IP. */
export function defaultName(host) {
  const h = String(host).replace(/^\[|\]$/g, "");
  return /^[\d.]+$/.test(h) || h.includes(":") ? h : (h.split(".")[0] || h);
}

const key = (name) => String(name).trim().toLowerCase();
const origin = (link) => new URL(link).origin;
const valid = (link) => parseLink(link).ok;

let counter = 0;
const newId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Adds a computer, or another address for the computer of the same name; it becomes the last one used. */
export function addComputer(store, { name, link }) {
  const wanted = String(name || defaultName(new URL(link).hostname)).trim();
  const computers = store.computers.map((c) => ({ ...c, links: [...c.links] }));
  let target = computers.find((c) => key(c.name) === key(wanted));
  if (!target) {
    target = { id: newId(), name: wanted, links: [] };
    computers.push(target);
  }
  // a new sign-in link for the same address (a new code) replaces the old one
  const at = target.links.findIndex((l) => origin(l) === origin(link));
  if (at >= 0) target.links[at] = link;
  else target.links.push(link);
  return { computers, last: target.id };
}

export const renameComputer = (store, id, name) => ({
  ...store,
  computers: store.computers.map((c) => (c.id === id && String(name).trim() ? { ...c, name: String(name).trim() } : c)),
});

export function removeComputer(store, id) {
  const computers = store.computers.filter((c) => c.id !== id);
  return { computers, last: store.last === id ? (computers[0]?.id ?? null) : store.last };
}

/** Remembers which address worked, so it is tried first next time. */
export const markWorking = (store, id, link) => ({
  computers: store.computers.map((c) => (c.id === id && c.links.includes(link) ? { ...c, links: [link, ...c.links.filter((l) => l !== link)] } : c)),
  last: id,
});

export const orderedLinks = (computer) => [...computer.links];

/** An address to show a person: the host (and port), never the key. */
export function shownAddress(link) {
  const u = new URL(link);
  return u.host;
}

/** Which network an address is on, in words a person knows. */
export function networkKind(link) {
  const h = new URL(link).hostname;
  const ip = h.match(/^100\.(\d+)\.\d+\.\d+$/);
  return h.endsWith(".ts.net") || (ip && +ip[1] >= 64 && +ip[1] <= 127) ? "Tailscale" : "home network";
}

export const saveStore = (store) => JSON.stringify(store);

/** The saved list, or an empty one when nothing is saved or it is damaged. Only web links are kept. */
export function loadStore(text) {
  try {
    const data = JSON.parse(text ?? "");
    const computers = (Array.isArray(data?.computers) ? data.computers : [])
      .map((c) => ({ id: String(c?.id ?? ""), name: String(c?.name ?? "").trim(), links: (Array.isArray(c?.links) ? c.links : []).filter((l) => typeof l === "string" && valid(l)) }))
      .filter((c) => c.id && c.name && c.links.length);
    return { computers, last: computers.some((c) => c.id === data?.last) ? data.last : (computers[0]?.id ?? null) };
  } catch {
    return emptyStore();
  }
}

/** The camera's state from the scanner plugin's check_permissions / request_permissions reply ({ camera: "granted" }). */
export function cameraState(reply) {
  const state = typeof reply === "string" ? reply : reply?.camera;
  return typeof state === "string" ? state : "denied";
}
