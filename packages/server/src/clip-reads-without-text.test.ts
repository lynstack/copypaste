import type * as DbModule from "@copypaste/db/queries";
import { CLIP_CREATED_AT_HEADER } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { callRoute, clipRow, fileRow, keyed, pendingFileRow } from "./test/clip-fixtures.ts";
import { queueAsRegistered, resetWorld, world } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";
import { testDeps, testLiveSync } from "./test/test-deps.ts";

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("./owner-token.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof OwnerTokenModule>()),
  ...(await import("./test/clip-route-world.ts")).ownerTokenDoubles,
}));
vi.mock("@copypaste/db/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof DbModule>()),
  ...(await import("./test/clip-route-world.ts")).dbDoubles,
}));
vi.mock("./announce.ts", async () => (await import("./test/clip-route-world.ts")).announceDoubles);

const deps = testDeps();
const {
  removeClip,
  changeClipExpiry,
  getClip,
  revealClip,
  startFileUpload,
  confirmFileUpload,
  getFileUrl,
  removeFile,
  grantRealtimeAccess,
} = createApiRoutes(deps);

const slug = { slug: "my-clip" };
const file = { slug: "my-clip", fileId: fileRow().id };
const SHOWN = { [CLIP_CREATED_AT_HEADER]: clipRow().created_at };
const FAR_OFF = "9999-12-31T23:59:59.000Z";
const at = { baseCreatedAt: clipRow().created_at, mustExist: true } as const;

beforeEach(() => {
  resetWorld();
  world.owner = true;
  const liveSync = testLiveSync();
  deps.liveSync = () => liveSync;
});

/**
 * Each request whose response omits the clip's text, and the status it returns: it reads the
 * clip without its text, which may be megabytes, never whole.
 */
const WITHOUT_TEXT: [string, () => Promise<Response>, number][] = [
  ["an append", () => putClip({ ...at, update: "AAAA", baseVersion: 3, expectKeyId: null }), 200],
  ["a setting change", () => putClip({ ...at, burnAfterRead: true, baseBurnVersion: 0 }), 200],
  // What the device lacks is read alone: the snapshot and the updates on top of the state.
  ["a whole save behind the clip", () => putClip({ ...at, content: "x", baseVersion: 2 }), 409],
  [
    "a deletion",
    () => callRoute(removeClip, slug, { method: "DELETE", headers: keyed(SHOWN) }),
    200,
  ],
  [
    "an expiry change",
    () =>
      callRoute(changeClipExpiry, slug, {
        body: { minutes: 15, baseExpiryVersion: 0 },
        headers: keyed(SHOWN),
      }),
    200,
  ],
  ["a file's link", () => callRoute(getFileUrl, file, { method: "GET" }), 200],
  [
    "an upload's registration",
    () =>
      callRoute(startFileUpload, slug, {
        body: { name: "a.txt", mime: "text/plain", size: 5, keyId: null },
        headers: keyed(SHOWN),
      }),
    201,
  ],
  [
    "a file's removal",
    () => callRoute(removeFile, file, { method: "DELETE", headers: SHOWN }),
    200,
  ],
  ["a live-sync grant", () => callRoute(grantRealtimeAccess, slug), 200],
];

describe("a request answering without the text", () => {
  it.each(WITHOUT_TEXT)("%s reads the clip without it", async (_request, send, status) => {
    world.current = clipRow({ version: 3, expires_at: FAR_OFF, clip_files: [fileRow()] });
    expect((await send()).status).toBe(status);
    expect(world.wholeReads).toBe(0);
  });

  it("an upload's confirm reads the clip without it", async () => {
    world.current = clipRow({ clip_files: [pendingFileRow()] });
    queueAsRegistered(pendingFileRow());
    const res = await callRoute(confirmFileUpload, file, { headers: SHOWN });
    expect(res.status).toBe(200);
    expect(world.wholeReads).toBe(0);
  });
});

describe("a request answering with the text", () => {
  it.each([
    ["a load", () => callRoute(getClip, slug, { method: "GET" })],
    [
      "a reveal",
      () => callRoute(revealClip, slug, { body: { expectKeyId: null }, headers: keyed(SHOWN) }),
    ],
  ])("%s reads the clip whole, once", async (_request, send) => {
    world.current = clipRow({ content: "words" });
    const res = await send();
    expect(await res.json()).toMatchObject({ clip: { content: "words" } });
    expect(world.wholeReads).toBe(1);
  });
});
