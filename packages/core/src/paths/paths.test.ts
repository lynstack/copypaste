import { describe, expect, it } from "vitest";
import {
  API_PATHS,
  CLIP_SUBROUTES,
  clipFileRoute,
  clipLinkRoute,
  byLinkFileRoute,
  HOST_FIRST_FILES,
  isReservedBasePath,
  pathBelow,
  siteRoot,
} from "./paths.ts";

describe("pathBelow", () => {
  it.each([
    ["/", "", "/"],
    ["/my-clip", "", "/my-clip"],
    ["/paste", "/paste", ""],
    ["/paste/", "/paste", "/"],
    ["/paste/my-clip", "/paste", "/my-clip"],
    ["/paste/api/clip/x", "/paste", "/api/clip/x"],
    ["/PASTE/my-clip", "/paste", "/my-clip"],
    ["/Paste", "/paste", ""],
    ["/paste/My-Clip", "/paste", "/My-Clip"],
    ["/a/b/x", "/a/b", "/x"],
  ])("finds %s below %j at %j", (pathname, basePath, rest) => {
    expect(pathBelow(pathname, basePath)).toBe(rest);
  });

  it.each([
    ["/", "/paste"],
    ["/pasted", "/paste"],
    ["/pasted/my-clip", "/paste"],
    ["/past", "/paste"],
    ["/other/my-clip", "/paste"],
    ["/a/x", "/a/b"],
  ])("finds %s outside %j", (pathname, basePath) => {
    expect(pathBelow(pathname, basePath)).toBeNull();
  });
});

describe("the app's files a host may serve its own of", () => {
  it("are its robots, its sitemap and its install icons", () => {
    expect(HOST_FIRST_FILES).toEqual([
      "robots.txt",
      "sitemap.xml",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
    ]);
  });
});

describe("isReservedBasePath", () => {
  it.each([
    "/api",
    "/API/x",
    "/_next",
    "/_vercel/x",
    "/copypaste-app",
    "/Copypaste-App/x",
    "/favicon.ico",
    "/icon-192.png",
  ])("refuses %s, which the root serves", (basePath) => {
    expect(isReservedBasePath(basePath)).toBe(true);
  });

  it.each(["", "/paste", "/apis", "/tools/api", "/english", "/en", "/vi/x", "/copypaste"])(
    "takes %j",
    (basePath) => {
      expect(isReservedBasePath(basePath)).toBe(false);
    },
  );
});

describe("a clip's API routes", () => {
  it("keeps each route as clients across a deploy call it, none naming the clip", () => {
    expect(API_PATHS.clip).toBe("/api/clip");
    expect(API_PATHS.clipSubroutes).toBe(`${API_PATHS.clip}/`);
    expect(CLIP_SUBROUTES).toEqual({
      extend: "/extend",
      files: "/files",
      reveal: "/reveal",
      realtime: "/realtime",
      keySlots: "/key-slots",
      rekey: "/key",
      links: "/links",
      byLink: "/by-link",
      byLinkRealtime: "/by-link/realtime",
      byLinkInbox: "/by-link/inbox",
      byLinkEntries: "/by-link/entries",
      entries: "/entries",
    });
    expect(byLinkFileRoute("f1")).toBe("/by-link/files/f1");
    expect(clipFileRoute("f1")).toBe("/files/f1");
    expect(clipLinkRoute("l1")).toBe("/links/l1");
  });
});

it.each([
  ["", "/"],
  ["/paste", "/paste"],
])("roots the app mounted under %j at %s", (basePath, root) => {
  expect(siteRoot(basePath)).toBe(root);
});
