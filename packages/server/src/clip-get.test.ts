import type * as DbModule from "@copypaste/db/queries";
import {
  CLIP_KEY_PROOF_HEADER,
  clipEtag,
  HELD_CLIP_HEADER,
  keyProofHeader,
} from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  expectRefusal,
  fileRow,
  IN_SLOTS,
  pendingFileRow,
  proofHeaders,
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

  describe("of an encrypted clip", () => {
    const LOCKED = { locked: true, keyId: SAVE_CASE.keyId, keySlots: [PASSPHRASE_SLOT, LINK_SLOT] };
    const PROOF_HASH = hashSecret(SAVE_CASE.keyProof);
    // Of a key proof's form, but another key's.
    const OTHER = `${SAVE_CASE.keyProof.startsWith("A") ? "B" : "A"}${SAVE_CASE.keyProof.slice(1)}`;
    const OTHER_PROOF = { [CLIP_KEY_PROOF_HEADER]: OTHER };
    const SHORT_PROOF = { [CLIP_KEY_PROOF_HEADER]: SAVE_CASE.keyProof.slice(1) };

    it("answers it whole to a device proving its key, renewing it for that proof", async () => {
      world.current = clipRow({ ...IN_SLOTS, content: "c2VhbGVk" });
      const res = await callRoute(getClip, route, { method: "GET", headers: proofHeaders(true) });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject({
        content: "c2VhbGVk",
        keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
      });
      expect(world.renewedFor).toEqual([[PROOF_HASH]]);
    });

    it("answers it whole to a device sending its key's proof beside another's, renewing it for both", async () => {
      world.current = clipRow({ ...IN_SLOTS, content: "c2VhbGVk" });
      const both = { [CLIP_KEY_PROOF_HEADER]: keyProofHeader([OTHER, SAVE_CASE.keyProof]) };
      const res = await callRoute(getClip, route, { method: "GET", headers: both });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject({ content: "c2VhbGVk" });
      expect(world.renewedFor).toEqual([[hashSecret(OTHER), PROOF_HASH]]);
    });

    it.each([
      { who: "a stranger", owner: false, headers: {} },
      { who: "its creator", owner: true, headers: {} },
      { who: "a device sending another key's proof", owner: false, headers: OTHER_PROOF },
    ])("answers its slots alone, no ciphertext, to $who", async ({ owner, headers }) => {
      const row = clipRow({ ...IN_SLOTS, content: "c2VhbGVk", crdt_state: "c3RhdGU=" });
      world.current = row;
      world.owner = owner;
      const res = await callRoute(getClip, route, { method: "GET", headers });
      expect(res.status).toBe(200);
      const { clip } = await res.json();
      expect(clip).toEqual({
        ...LOCKED,
        slug: "my-clip",
        createdAt: row.created_at,
        version: row.version,
        expiresAt: row.expires_at,
      });
      expect(world.renewedFor).toEqual([headers === OTHER_PROOF ? [hashSecret(OTHER)] : []]);
    });

    it("refuses a proof not of a key proof's form, renewing nothing", async () => {
      world.current = clipRow(IN_SLOTS);
      const res = await callRoute(getClip, route, { method: "GET", headers: SHORT_PROOF });
      expect(res.status).toBe(400);
      expect(world.renewedFor).toEqual([[]]);
    });

    it("answers 304 to a device holding it that proves its key, and its slots to one that doesn't", async () => {
      world.current = clipRow(IN_SLOTS);
      const held = { createdAt: world.current.created_at, version: 1, isOwner: false };
      const etag = { [HELD_CLIP_HEADER]: clipEtag(held) };
      const proving = await callRoute(getClip, route, {
        method: "GET",
        headers: { ...etag, ...proofHeaders(true) },
      });
      expect(proving.status).toBe(304);
      const res = await callRoute(getClip, route, { method: "GET", headers: etag });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toEqual(expect.objectContaining(LOCKED));
      expect(world.renewedFor).toEqual([[PROOF_HASH], []]);
    });
  });

  describe("of an encrypted burn-after-read clip", () => {
    const sealedInSlots = () => clipRow({ ...IN_SLOTS, burn_after_read: true });
    const SEALED_IN_SLOTS = {
      sealed: true,
      encrypted: true,
      keyId: SAVE_CASE.keyId,
      keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
    };

    it("seals it for a stranger proving its key, with its slots", async () => {
      world.current = sealedInSlots();
      const res = await callRoute(getClip, route, { method: "GET", headers: proofHeaders(true) });
      expect(res.status).toBe(200);
      const { clip } = await res.json();
      expect(clip).toMatchObject(SEALED_IN_SLOTS);
      expect(clip).not.toHaveProperty("content");
    });

    it("answers a stranger proving none of its key its locked form, as of a clip that doesn't burn", async () => {
      world.current = sealedInSlots();
      const res = await callRoute(getClip, route, { method: "GET" });
      expect(res.status).toBe(200);
      const { clip } = await res.json();
      world.current = clipRow(IN_SLOTS);
      const notBurning = (await (await callRoute(getClip, route, { method: "GET" })).json()).clip;
      expect(clip).toEqual(notBurning);
      expect(clip).toMatchObject({ locked: true, keyId: SAVE_CASE.keyId });
    });

    it("seals it for a stranger holding it, answering no 304", async () => {
      world.current = sealedInSlots();
      const held = { createdAt: world.current.created_at, version: 1, isOwner: false };
      const headers = { [HELD_CLIP_HEADER]: clipEtag(held), ...proofHeaders(true) };
      const res = await callRoute(getClip, route, { method: "GET", headers });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject(SEALED_IN_SLOTS);
    });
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
