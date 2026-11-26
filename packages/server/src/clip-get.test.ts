import type * as DbModule from "@copypaste/db/queries";
import { clipEtag, HELD_CLIP_HEADER } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  expectRefusal,
  fileRow,
  pendingFileRow,
  SHOWN_FILE,
} from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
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
const { getClip } = createApiRoutes(deps);

const route = { slug: "my-clip" };

beforeEach(resetWorld);

describe("GET /api/clip", () => {
  it("returns the clip with its confirmed files", async () => {
    world.current = clipRow({ clip_files: [fileRow(), pendingFileRow({ id: "x" })] });
    const body = await (await callRoute(getClip, route, { method: "GET" })).json();
    expect(body.clip.content).toBe("hello");
    expect(body.clip.files).toEqual([SHOWN_FILE]);
  });

  it("returns the text's CRDT state, or null before a save sent one", async () => {
    world.current = clipRow({ crdt_state: "c3RhdGU=" });
    let body = await (await callRoute(getClip, route, { method: "GET" })).json();
    expect(body.clip.state).toBe("c3RhdGU=");
    world.current = clipRow();
    body = await (await callRoute(getClip, route, { method: "GET" })).json();
    expect(body.clip.state).toBeNull();
  });

  it("hides a burn-after-read clip's content from strangers", async () => {
    world.current = clipRow({ burn_after_read: true });
    const body = await (await callRoute(getClip, route, { method: "GET" })).json();
    expect(body.clip).toEqual(expect.objectContaining({ sealed: true }));
    expect(JSON.stringify(body)).not.toContain("hello");
  });

  it("404s for a missing clip", async () => {
    world.current = null;
    await expectRefusal(callRoute(getClip, route, { method: "GET" }), 404, "notFound");
  });

  describe("naming the clip the device holds", () => {
    const holding = (held: { createdAt: string; version: number; isOwner: boolean }) =>
      callRoute(getClip, route, {
        method: "GET",
        headers: { [HELD_CLIP_HEADER]: clipEtag(held) },
        ownerToken: held.isOwner ? "token" : undefined,
      });
    const asHeld = () => ({
      createdAt: world.current?.created_at ?? "",
      version: world.current?.version ?? 0,
      isOwner: false,
    });

    it("404s once the clip held is gone", async () => {
      const held = asHeld();
      world.current = null;
      await expectRefusal(holding(held), 404, "notFound");
      expect(world.heldLookups).toBe(1);
    });

    it("tags the clip it returns, as a device then names it", async () => {
      const res = await callRoute(getClip, route, { method: "GET" });
      expect(res.headers.get("etag")).toBe(clipEtag(asHeld()));
    });

    it("answers 304 with no body while the clip is as held", async () => {
      const res = await holding(asHeld());
      expect(res.status).toBe(304);
      expect(await res.text()).toBe("");
      expect(res.headers.get("etag")).toBe(clipEtag(asHeld()));
      expect(res.headers.get("cache-control")).toBe("no-store");
    });

    it("returns the clip once it moved on, or is another clip under the name", async () => {
      const held = asHeld();
      world.current = clipRow({ version: held.version + 1 });
      expect((await holding(held)).status).toBe(200);
      world.current = clipRow({ created_at: "2026-02-01T00:00:00.000Z" });
      const res = await holding(held);
      expect(res.status).toBe(200);
      expect((await res.json()).clip.content).toBe("hello");
    });

    it("returns the clip whole to a requester other than the one it was held as", async () => {
      world.owner = true;
      world.current = clipRow({ owner_token_hash: "hash" });
      const res = await holding(asHeld()); // held as a reader, asked as the creator
      expect(res.status).toBe(200);
      expect((await res.json()).clip.isOwner).toBe(true);
    });

    it("checks the reader against the clip it returns when loading it whole after all", async () => {
      const held = { ...asHeld(), isOwner: true }; // a tag naming the creator, sent by a stranger
      world.afterHeldLookup = () => {
        world.current = clipRow({ burn_after_read: true, created_at: "2026-02-01T00:00:00.000Z" });
      };
      const res = await callRoute(getClip, route, {
        method: "GET",
        headers: { [HELD_CLIP_HEADER]: clipEtag(held) },
      });
      expect((await res.json()).clip).toMatchObject({ sealed: true });
      expect(res.headers.get("etag")).toBeNull();
    });

    it("never answers 304 to a stranger on a burn-after-read clip, which tells the version", async () => {
      world.current = clipRow({ burn_after_read: true });
      const res = await holding(asHeld());
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject({ sealed: true });
      expect(res.headers.get("etag")).toBeNull();
    });

    it("loads the clip whole for a tag it didn't write", async () => {
      const res = await callRoute(getClip, route, {
        method: "GET",
        headers: { [HELD_CLIP_HEADER]: '"something else"' },
      });
      expect(res.status).toBe(200);
      expect(world.heldLookups).toBe(0);
    });
  });
});
