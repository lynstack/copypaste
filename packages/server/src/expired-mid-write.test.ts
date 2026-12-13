import type * as DbModule from "@copypaste/db/queries";
import { CLIP_CREATED_AT_HEADER } from "@copypaste/protocol/api";
import { beforeEach, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  expectRefusal,
  fileRow,
  keyed,
  TO_CLIP_ROW,
} from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";
import { testDeps } from "./test/test-deps.ts";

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
const routes = createApiRoutes(deps);

const NOW = Date.parse("2026-01-01T00:00:00Z");
/** Its expiry, a minute on: the route reads the clip live, and writes once it passed. */
const EXPIRES_AT = "2026-01-01T00:01:00.000Z";
const pending = fileRow({ id: "55555555-5555-4555-8555-555555555555", uploaded: false });
const shown = fileRow({ id: "66666666-6666-4666-8666-666666666666" });
const SHOWN = { [CLIP_CREATED_AT_HEADER]: clipRow().created_at };

beforeEach(() => {
  resetWorld();
  vi.useFakeTimers({ now: NOW });
  world.owner = true;
  world.current = clipRow({ expires_at: EXPIRES_AT, clip_files: [pending, shown] });
  // The clip expires between the route's read and its write, which finds it so under its lock.
  world.beforeWrite = () => vi.setSystemTime(Date.parse(EXPIRES_AT) + 1_000);
});

/** Each write to a clip that exists, and the refusal it gets once the clip expired. */
const WRITES: Record<string, { send: () => Promise<Response>; status: number; code: string }> = {
  "a save": {
    send: () => putClip({ content: "late", baseVersion: 1, ...TO_CLIP_ROW }, { headers: SHOWN }),
    status: 404,
    code: "notFound",
  },
  "an append": {
    send: () =>
      putClip(
        {
          update: "dXBk",
          baseVersion: 1,
          baseCreatedAt: clipRow().created_at,
          mustExist: true,
          expectKeyId: null,
        },
        { headers: SHOWN },
      ),
    status: 404,
    code: "notFound",
  },
  "an expiry change": {
    send: () =>
      callRoute(
        routes.changeClipExpiry,
        { slug: "my-clip" },
        {
          body: { minutes: 60, baseExpiryVersion: 0 },
          headers: keyed(SHOWN),
        },
      ),
    status: 404,
    code: "notFound",
  },
  "a deletion": {
    send: () =>
      callRoute(
        routes.removeClip,
        { slug: "my-clip" },
        { method: "DELETE", headers: keyed(SHOWN) },
      ),
    status: 404,
    code: "notFound",
  },
  "a reveal": {
    send: () => {
      world.owner = false;
      if (world.current) world.current = { ...world.current, burn_after_read: true };
      return callRoute(
        routes.revealClip,
        { slug: "my-clip" },
        {
          body: { expectKeyId: null },
          headers: keyed(SHOWN),
        },
      );
    },
    status: 404,
    code: "notFound",
  },
  "a file's registration": {
    send: () =>
      callRoute(
        routes.startFileUpload,
        { slug: "my-clip" },
        { body: { name: "a", mime: "", size: 5, keyId: null }, headers: keyed(SHOWN) },
      ),
    status: 404,
    code: "notFound",
  },
  "a file's confirmation": {
    send: () =>
      callRoute(
        routes.confirmFileUpload,
        { slug: "my-clip", fileId: pending.id },
        {
          headers: SHOWN,
        },
      ),
    status: 404,
    code: "fileNotFound",
  },
  "a file's removal": {
    send: () =>
      callRoute(
        routes.removeFile,
        { slug: "my-clip", fileId: shown.id },
        {
          method: "DELETE",
          headers: SHOWN,
        },
      ),
    status: 404,
    code: "fileNotFound",
  },
};

it.each(Object.entries(WRITES))(
  "refuses %s once the clip expired under its lock, as the clip not found",
  async (_, { send, status, code }) => {
    await expectRefusal(send(), status, code);
    expect(world.announced).toEqual([]);
    expect(world.current?.version).toBe(1);
  },
);
