// The dashboard installs from the browser as its own app window: a web app manifest with Progressor's
// name and icons, linked from the page and served with the manifest's content type.
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { Project } from "../src/project.js";
import { tempDir } from "./tmp.js";

const UI = join(import.meta.dirname, "..", "src", "ui");

/** A PNG's width and height, from its IHDR header. */
const pngSize = (file: string) => {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
};

interface Manifest {
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}
const manifest = (): Manifest => JSON.parse(readFileSync(join(UI, "manifest.webmanifest"), "utf8"));

describe("the web app manifest", () => {
  it("names the app Progressor and opens the dashboard in its own window", () => {
    const m = manifest();
    expect(m.name).toBe("Progressor");
    expect(m.short_name).toBe("Progressor");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
  });

  it("takes its colours from the Light theme", () => {
    const css = readFileSync(join(UI, "styles.css"), "utf8");
    const light = /:root\[data-theme="light"\] \{([^}]*)\}/.exec(css)![1]!;
    const value = (name: string) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(light)![1];
    const m = manifest();
    expect(m.theme_color).toBe(value("accent"));
    expect(m.background_color).toBe(value("bg"));
  });

  it("has 192 and 512 icons and a maskable one, each the size it says", () => {
    const { icons } = manifest();
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      expect(pngSize(join(UI, icon.src))).toBe(icon.sizes);
    }
    const any = icons.filter((i) => (i.purpose ?? "any") === "any").map((i) => i.sizes);
    expect(any).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
  });

  it("is linked from the page, with an icon for Apple's home screen", () => {
    const html = readFileSync(join(UI, "index.html"), "utf8");
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest">');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">');
    expect(html).toContain(`<meta name="theme-color" content="${manifest().theme_color}">`);
    expect(pngSize(join(UI, "icons", "apple-touch-icon.png"))).toBe("180x180");
  });

  it("is copied into the build with its icons", () => {
    const build = readFileSync(join(import.meta.dirname, "..", "scripts", "build-ui.mjs"), "utf8");
    expect(build).toContain("manifest.webmanifest");
    expect(build).toContain("icons");
  });
});

describe("the dashboard serves the manifest", () => {
  let d: Dashboard;
  beforeEach(async () => {
    const project = new Project({ root: tempDir("progressor-install-"), session: { id: "s-a", pid: process.pid } });
    d = await startDashboard({ project, registryFile: join(tempDir("progressor-install-reg-"), "projects.json"), port: 20000 + Math.floor(Math.random() * 20000), uiDir: UI });
  });
  afterEach(async () => {
    await d.close();
  });

  const get = (path: string) =>
    new Promise<{ status: number; type: string | undefined; body: Buffer }>((done, fail) => {
      request({ host: "127.0.0.1", port: d.port, path, headers: { host: `localhost:${d.port}` } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => done({ status: res.statusCode!, type: res.headers["content-type"], body: Buffer.concat(chunks) }));
      })
        .on("error", fail)
        .end();
    });

  it("with the manifest's content type", async () => {
    const res = await get("/manifest.webmanifest");
    expect(res.status).toBe(200);
    expect(res.type).toBe("application/manifest+json; charset=utf-8");
    expect(JSON.parse(res.body.toString("utf8")).name).toBe("Progressor");
  });

  it("and its icons as PNGs", async () => {
    for (const icon of [...manifest().icons.map((i) => i.src), "/icons/apple-touch-icon.png"]) {
      const res = await get(icon);
      expect(res.status, icon).toBe(200);
      expect(res.type).toBe("image/png");
    }
  });
});
