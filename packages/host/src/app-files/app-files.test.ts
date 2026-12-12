import { APP_PATHS } from "@copypaste/core/paths";
import { DOWNLOAD_WORKER_SOURCE } from "@copypaste/react/shared/download";
import { shareWorkerSource } from "@copypaste/react/shared/share-target";
import { describe, expect, it } from "vitest";
import {
  APP_FILES,
  appIconBytes,
  MANIFEST_PATH,
  serveAppFile,
  type AppIconName,
} from "./app-files";
import { pngSize } from "../testing/png-size";
import { shellConfig } from "../testing/shell-config";

type Manifest = {
  name: string;
  short_name: string;
  start_url: string;
  display: string;
  scope?: string;
  id?: string;
  share_target: { action: string; method: string; enctype: string; params: object };
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
};

const serveFile = async (file: string, basePath = "") =>
  serveAppFile(shellConfig({ client: { basePath } }), file);

const manifestOf = async (basePath: string) =>
  (await (await serveFile("manifest.webmanifest", basePath)).json()) as Manifest;

describe("the app's files", () => {
  it("are each a path the app serves below its base path", () => {
    const files = [...APP_FILES];
    expect(files).toEqual([
      "manifest.webmanifest",
      "robots.txt",
      "sitemap.xml",
      "download-worker.js",
      "share-worker.js",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
    ]);
    expect(APP_PATHS.filter((path) => !path.endsWith("/"))).toEqual(files);
    expect(MANIFEST_PATH).toBe(`/${files[0]}`);
  });

  it("answer 404 for a name that is none of them", async () => {
    expect((await serveFile("humans.txt")).status).toBe(404);
    expect((await serveFile("toString")).status).toBe(404);
  });
});

describe("the web app manifest", () => {
  it("is served as a manifest, naming the installed app after the site, opening at its home", async () => {
    const response = await serveFile("manifest.webmanifest");
    expect(response.headers.get("content-type")).toBe("application/manifest+json");
    expect(await manifestOf("")).toMatchObject({
      name: "CopyPaste",
      short_name: "CopyPaste",
      start_url: "/",
    });
    expect((await manifestOf("/paste")).start_url).toBe("/paste");
  });

  it("opens the installed app in a window of its own, leaving its scope and id to the browser", async () => {
    const manifest = await manifestOf("/paste");
    expect(manifest.display).toBe("standalone");
    expect(manifest).not.toHaveProperty("scope");
    expect(manifest).not.toHaveProperty("id");
  });

  it.each([
    ["", "/clip-share/"],
    ["/paste", "/paste/clip-share/"],
  ])(
    "below %j, takes what other apps share, posted to the share worker's folder",
    async (basePath, action) => {
      expect((await manifestOf(basePath)).share_target).toEqual({
        action,
        method: "POST",
        enctype: "multipart/form-data",
        params: {
          title: "title",
          text: "text",
          url: "url",
          files: [{ name: "files", accept: ["*/*"] }],
        },
      });
    },
  );

  it("names the installed app by the name the site sets", async () => {
    const config = shellConfig({ client: { siteName: "Acme Paste" } });
    const response = await serveAppFile(config, "manifest.webmanifest");
    expect(await response.json()).toMatchObject({ name: "Acme Paste", short_name: "Acme Paste" });
  });

  it("lists icons below the app's base path that exist at the size they claim", async () => {
    const { icons } = await manifestOf("/paste");
    expect(icons.map((icon) => [icon.src, icon.purpose])).toEqual([
      ["/paste/icon-192.png", undefined],
      ["/paste/icon-512.png", undefined],
      ["/paste/icon-maskable-512.png", "maskable"],
    ]);
    for (const icon of icons) {
      const name = icon.src.slice("/paste/".length) as AppIconName;
      expect(icon.type).toBe("image/png");
      expect(pngSize(appIconBytes(name)), name).toBe(icon.sizes);
    }
  });
});

describe("an app icon", () => {
  it("is served as its PNG", async () => {
    const response = await serveFile("icon-192.png");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(appIconBytes("icon-192.png"));
  });
});

describe("the download worker", () => {
  it("is served as the script the page's downloads speak to", async () => {
    const response = await serveFile("download-worker.js", "/paste");
    expect(response.headers.get("content-type")).toBe("text/javascript");
    expect(await response.text()).toBe(DOWNLOAD_WORKER_SOURCE);
  });
});

describe("the share worker", () => {
  it.each([
    ["", "/"],
    ["/paste", "/paste"],
  ])(
    "below %j, is served as the script that sends shares to the home page",
    async (basePath, home) => {
      const response = await serveFile("share-worker.js", basePath);
      expect(response.headers.get("content-type")).toBe("text/javascript");
      expect(await response.text()).toBe(shareWorkerSource(home));
    },
  );
});

describe("robots.txt", () => {
  it.each([
    ["", "Disallow: /api/", "Sitemap: https://copy.example/sitemap.xml"],
    ["/paste", "Disallow: /paste/api/", "Sitemap: https://copy.example/paste/sitemap.xml"],
  ])(
    "below %j, keeps crawlers out of the API alone and names the sitemap",
    async (basePath, ...lines) => {
      const response = await serveFile("robots.txt", basePath);
      expect(response.headers.get("content-type")).toBe("text/plain");
      expect((await response.text()).split("\n")).toEqual(["User-agent: *", ...lines, ""]);
    },
  );
});

describe("sitemap.xml", () => {
  it("lists the home page once in each language, each naming the others", async () => {
    const response = await serveFile("sitemap.xml", "/paste");
    expect(response.headers.get("content-type")).toBe("application/xml");
    const xml = await response.text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(locs).toEqual(["https://copy.example/paste", "https://copy.example/paste?lang=vi"]);
    const alternates = [...xml.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((match) => [
      match[1],
      match[2],
    ]);
    expect(alternates.slice(0, 3)).toEqual([
      ["en", "https://copy.example/paste"],
      ["vi", "https://copy.example/paste?lang=vi"],
      ["x-default", "https://copy.example/paste"],
    ]);
    expect(alternates).toHaveLength(6);
  });

  it("lists the site's language at its root, and names it the default", async () => {
    const config = shellConfig({ client: { defaultLocale: "vi" } });
    const xml = await (await serveAppFile(config, "sitemap.xml")).text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(locs).toEqual(["https://copy.example/?lang=en", "https://copy.example/"]);
    expect(xml).toContain('hreflang="x-default" href="https://copy.example/"');
  });
});
