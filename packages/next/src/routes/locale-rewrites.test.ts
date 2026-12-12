import { CLIP_LINK_PAGE, HOST_ROOT_PATHS } from "@copypaste/core/paths";
import { LOCALES, pickLocale } from "@copypaste/react/locales";
import { describe, expect, it } from "vitest";
import { appFileFallbacks, mountRewrites } from "./locale-rewrites";
import { serve } from "../testing";

describe("localeRewrites", () => {
  it("serves the browser's first language when the site speaks it, else English", () => {
    expect(serve({ path: "/clip" })).toBe("/copypaste-app/en/clip");
    expect(serve({ path: "/clip" }, { "accept-language": "vi-VN,vi;q=0.9" })).toBe(
      "/copypaste-app/vi/clip",
    );
    expect(serve({ path: "/" }, { "accept-language": "vi" })).toBe("/copypaste-app/vi");
    expect(serve({ path: "/" }, { "accept-language": "en-US,vi;q=0.9" })).toBe("/copypaste-app/en");
    expect(serve({ path: "/" }, { "accept-language": "video" })).toBe("/copypaste-app/en");
  });

  it("lets a picked language beat the browser's, and a link's language beat both", () => {
    const vi = { "accept-language": "vi" };
    expect(serve({ path: "/", cookies: { lang: "en" } }, vi)).toBe("/copypaste-app/en");
    expect(serve({ path: "/", cookies: { lang: "fr" } }, vi)).toBe("/copypaste-app/vi");
    expect(serve({ path: "/", query: { lang: "vi" }, cookies: { lang: "en" } })).toBe(
      "/copypaste-app/vi",
    );
    expect(serve({ path: "/", query: { lang: "fr" }, cookies: { lang: "vi" } })).toBe(
      "/copypaste-app/vi",
    );
  });

  it("rewrites a path that looks like a language once, as any other", () => {
    expect(serve({ path: "/vi" })).toBe("/copypaste-app/en/vi");
    expect(serve({ path: "/en", cookies: { lang: "vi" } })).toBe("/copypaste-app/vi/en");
    expect(serve({ path: "/a/b" }, { "accept-language": "vi" })).toBe("/copypaste-app/vi/a/b");
  });

  it("serves the clip address's page in the reader's language, the clip's name never in its path", () => {
    expect(serve({ path: CLIP_LINK_PAGE }, { "accept-language": "vi" })).toBe(
      "/copypaste-app/vi/clip",
    );
    expect(serve({ path: CLIP_LINK_PAGE, query: { lang: "en" } })).toBe("/copypaste-app/en/clip");
  });

  it("sends the API, the cleanup and the health check to the app's routes, as at a base path", () => {
    expect(serve({ path: "/api/clip" })).toBe("/copypaste-app/api/clip");
    expect(serve({ path: "/api/clip/files/f1" })).toBe("/copypaste-app/api/clip/files/f1");
    expect(serve({ path: "/api/settings" })).toBe("/copypaste-app/api/settings");
    expect(serve({ path: "/api/cron/cleanup" })).toBe("/copypaste-app/api/cron/cleanup");
    expect(serve({ path: "/api/health" })).toBe("/copypaste-app/api/health");
  });

  it("leaves the host's API, Next's and Vercel's own paths and the favicon alone", () => {
    for (const path of [
      "/api/auth/session",
      "/api/clips/my-clip",
      "/copypaste-app/en/my-clip",
      "/_next/static/chunks/a.js",
      "/_vercel/insights/script.js",
      "/favicon.ico",
    ]) {
      expect(serve({ path, cookies: { lang: "vi" } }), path).toBe(path);
    }
    // Any other file at the root is taken for a page, which isn't found.
    expect(serve({ path: "/humans.txt" })).toBe("/copypaste-app/en/humans.txt");
  });

  const headers = ["vi", "VI", "vi-VN,vi;q=0.9", "Vi-vn", " vi ;q=1", "en-US,vi;q=0.9", "video"];
  it.each(
    LOCALES.flatMap((site) => [...headers, "en", "fr", ""].map((header) => ({ site, header }))),
  )(
    "picks the same language as pickLocale for Accept-Language $header on a site in $site",
    ({ site, header }) => {
      expect(serve({ path: "/clip" }, { "accept-language": header }, "", site)).toBe(
        `/copypaste-app/${pickLocale({ acceptLanguage: header }, site)}/clip`,
      );
    },
  );

  const hints = ["vi", "en", "fr", undefined];
  it.each(
    LOCALES.flatMap((site) =>
      hints.flatMap((query) => hints.map((cookie) => ({ site, query, cookie }))),
    ),
  )(
    "picks the same language as pickLocale for ?lang=$query and the cookie $cookie on a site in $site",
    ({ site, query, cookie }) => {
      const only = (value: string | undefined): Record<string, string> =>
        value === undefined ? {} : { lang: value };
      const request = { path: "/clip", query: only(query), cookies: only(cookie) };
      expect(serve(request, { "accept-language": "fr" }, "", site)).toBe(
        `/copypaste-app/${pickLocale({ query, cookie, acceptLanguage: "fr" }, site)}/clip`,
      );
    },
  );

  it("serves a site in Vietnamese at its root to a reader whose browser it doesn't speak", () => {
    expect(serve({ path: "/" }, { "accept-language": "fr" }, "", "vi")).toBe("/copypaste-app/vi");
    expect(serve({ path: "/" }, { "accept-language": "en" }, "", "vi")).toBe("/copypaste-app/en");
    expect(serve({ path: "/" }, { "accept-language": "fr" })).toBe("/copypaste-app/en");
  });
});

describe("the app mounted under a base path", () => {
  const under = (path: string, cookies: Record<string, string> = {}) =>
    serve({ path, cookies }, { "accept-language": "vi" }, "/paste");

  it("serves its pages below the base path, each in the reader's language", () => {
    expect(under("/paste")).toBe("/copypaste-app/vi");
    expect(under("/paste/clip")).toBe("/copypaste-app/vi/clip");
    expect(under("/paste/clip", { lang: "en" })).toBe("/copypaste-app/en/clip");
    expect(under(`/paste${CLIP_LINK_PAGE}`)).toBe("/copypaste-app/vi/clip");
  });

  it("sends its API and files below the base path to their routes", () => {
    expect(under("/paste/api/clip")).toBe("/copypaste-app/api/clip");
    expect(under("/paste/manifest.webmanifest")).toBe(
      "/copypaste-app/api/app-files/manifest.webmanifest",
    );
    expect(under("/paste/icon-192.png")).toBe("/copypaste-app/api/app-files/icon-192.png");
    expect(under("/paste/download-worker.js")).toBe(
      "/copypaste-app/api/app-files/download-worker.js",
    );
    expect(under("/paste/share-worker.js")).toBe("/copypaste-app/api/app-files/share-worker.js");
  });

  it("matches the base path in any case, as Next.js does", () => {
    expect(under("/PASTE/clip")).toBe("/copypaste-app/vi/clip");
  });

  it("sends only its API's own routes to the app's routes", () => {
    expect(under("/paste/api/live-sync")).toBe("/copypaste-app/api/live-sync");
    expect(under("/paste/api/version")).toBe("/copypaste-app/api/version");
    expect(under("/paste/api/auth")).toBe("/paste/api/auth");
  });

  it.each(HOST_ROOT_PATHS)("sends %s to the app's routes only at the host's root", (path) => {
    expect(under(`/paste${path}`)).toBe(`/paste${path}`);
    expect(under(path)).toBe(`/copypaste-app${path}`);
  });

  it("leaves its API's folder alone to its pages, as the root does", () => {
    expect(under("/paste/api")).toBe(serve({ path: "/api" }, { "accept-language": "vi" }));
    expect(under("/paste/api")).toBe("/copypaste-app/vi/api");
  });

  it.each([
    "/",
    "/about",
    "/pasted",
    "/en",
    "/vi/about",
    "/api/clip",
    "/api/version",
    "/_next/static/chunks/a.js",
    "/favicon.ico",
  ])("leaves the host's %s alone", (path) => {
    expect(under(path)).toBe(path);
  });
});

describe("mountRewrites", () => {
  it("sends the API's routes, those at the host's root and the app's files to their routes", () => {
    expect(serve({ path: "/manifest.webmanifest" })).toBe(
      "/copypaste-app/api/app-files/manifest.webmanifest",
    );
    expect(serve({ path: "/robots.txt" })).toBe("/copypaste-app/api/app-files/robots.txt");
    expect(mountRewrites().map((rule) => rule.source)).toEqual([
      "/api/clip",
      "/api/clip/:path+",
      "/api/live-sync",
      "/api/settings",
      "/api/version",
      "/api/cron/cleanup",
      "/api/health",
      "/manifest.webmanifest",
      "/download-worker.js",
      "/share-worker.js",
    ]);
  });
});

describe("appFileFallbacks", () => {
  it.each([
    ["", "/robots.txt"],
    ["", "/sitemap.xml"],
    ["/paste", "/paste/robots.txt"],
    ["", "/icon-192.png"],
    ["", "/icon-512.png"],
    ["/paste", "/paste/icon-maskable-512.png"],
  ])("below %j serves the app's %s where the host has none of its own", (basePath, path) => {
    const file = path.slice(path.lastIndexOf("/"));
    expect(serve({ path }, {}, basePath)).toBe(`/copypaste-app/api/app-files${file}`);
    expect(serve({ path, hostServes: [path] }, {}, basePath)).toBe(path);
  });

  it("comes after the host's files, never before them", () => {
    expect(mountRewrites().map((rule) => rule.source)).not.toContain("/robots.txt");
    expect(appFileFallbacks().map((rule) => rule.source)).toEqual([
      "/robots.txt",
      "/sitemap.xml",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
    ]);
  });
});

describe("mountRewrites under a reserved base path", () => {
  it.each(["/api", "/copypaste-app", "/Copypaste-App/x"])(
    "refuses %s, which the root serves",
    (basePath) => {
      expect(() => mountRewrites(basePath)).toThrow(
        `The base path ${basePath} starts with a path the site's root serves`,
      );
    },
  );
});
