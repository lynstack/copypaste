import { MAX_STORED_CRDT_STATE_BYTES } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { BESIDE_SAVE_CASES } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  clipRow,
  expectRefusal,
  fileRow,
  IN_SLOTS,
  pendingFileRow,
  proofHeaders,
  SHOWN_FILE,
  TO_CLIP_ROW,
} from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";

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

const KEY_ID = "AAAAAAAAAAAAAAAAAAAAAA==";
const SAVE_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_SAVE_ID = "44444444-4444-4444-8444-444444444444";
const NEW_SAVE_ID = "55555555-5555-4555-8555-555555555555";

beforeEach(resetWorld);

describe("PUT /api/clip with the whole text", () => {
  it("updates without echoing the content back", async () => {
    world.current = clipRow({
      clip_files: [fileRow(), pendingFileRow({ id: "pending" })],
    });
    const res = await putClip({ content: "new", ...TO_CLIP_ROW });
    const body = await res.json();
    expect(body.created).toBe(false);
    expect(body.clip).not.toHaveProperty("content");
    // Only uploaded files, as a load shows them.
    expect(body.clip.files).toEqual([SHOWN_FILE]);
    expect(world.updates[0]).toMatchObject({ content: "new", version: 2 });
  });

  it("saves over the version the words were typed on", async () => {
    world.current = clipRow({ version: 4 });
    expect((await putClip({ content: "mine", ...TO_CLIP_ROW, baseVersion: 4 })).status).toBe(200);
    expect(world.updateFilters[0]).toMatchObject({ version: 4 });
  });

  it("refuses stale words with what the device lacks, on the clip it typed them on", async () => {
    world.current = clipRow({
      version: 5,
      crdt_snapshot: "c25hcA==",
      clip_updates: [{ seq: 5, crdt_update: "dHdv" }],
    });
    const body = { content: "old", ...TO_CLIP_ROW, baseVersion: 4, expectKeyId: null };
    const res = await putClip(body);
    expect(await res.json()).toMatchObject({
      code: "stale",
      catchUp: {
        version: 5,
        createdAt: world.current.created_at,
        snapshot: "c25hcA==",
        updates: ["dHdv"],
      },
    });
    // Typed on another clip, or under another key: the device loads it.
    const otherClip = { ...body, baseCreatedAt: "2025-12-30T00:00:00.000Z" };
    expect(await (await putClip(otherClip)).json()).not.toHaveProperty("catchUp");
    const otherKey = { ...body, expectKeyId: KEY_ID };
    expect(await (await putClip(otherKey)).json()).not.toHaveProperty("catchUp");
  });

  it("refuses stale words with nothing to catch up from once the clip is gone", async () => {
    world.current = clipRow({ version: 5, crdt_snapshot: "c25hcA==" });
    world.beforeCatchUp = () => (world.current = null);
    const body = { content: "old", ...TO_CLIP_ROW, baseVersion: 4, expectKeyId: null };
    const res = await putClip({ ...body, baseCreatedAt: clipRow().created_at });
    expect(res.status).toBe(409);
    const answer = await res.json();
    expect(answer).toMatchObject({ code: "stale" });
    expect(answer).not.toHaveProperty("catchUp");
    expect(world.updates).toEqual([]);
  });

  it("saves over the version before when this device's own save beside it alone wrote since", async () => {
    world.current = clipRow({ version: 5, last_save_id: SAVE_ID, crdt_state: "c3RhdGU=" });
    const body = { content: "newer", ...TO_CLIP_ROW, baseVersion: 4, saveId: OTHER_SAVE_ID };
    expect((await putClip({ ...body, besideSaveId: SAVE_ID })).status).toBe(200);
    expect(world.updateFilters[0]).toMatchObject({ version: 5 });
    expect(world.updates[0]).toMatchObject({ last_save_id: OTHER_SAVE_ID, snapshot_version: 6 });
  });

  it.each(BESIDE_SAVE_CASES)(
    "counts its own save beside it as merged when $when: $counts",
    async ({ lastSaveIsBeside, versionsSince, stateStored, counts }) => {
      world.current = clipRow({
        version: 4 + versionsSince,
        last_save_id: lastSaveIsBeside ? SAVE_ID : OTHER_SAVE_ID,
        crdt_state: stateStored ? "c3RhdGU=" : null,
      });
      const body = { content: "newer", ...TO_CLIP_ROW, baseVersion: 4, saveId: NEW_SAVE_ID };
      const sent = { ...body, besideSaveId: SAVE_ID };
      if (counts) expect((await putClip(sent)).status).toBe(200);
      else await expectRefusal(putClip(sent), 409, "stale");
    },
  );

  it("stores the snapshot sent with a whole text and state, and the save that wrote them", async () => {
    world.current = clipRow({ version: 4 });
    const body = { content: "x", state: "c3RhdGU=", snapshot: "c25hcA==", saveId: SAVE_ID };
    await putClip({ ...body, ...TO_CLIP_ROW, baseVersion: 4 });
    expect(world.updates[0]).toMatchObject({ crdt_snapshot: "c25hcA==", last_save_id: SAVE_ID });
    world.current = clipRow({ version: 4 });
    await putClip({ content: "x", ...TO_CLIP_ROW, baseVersion: 4 });
    expect(world.updates[1]).toMatchObject({ crdt_snapshot: null, last_save_id: null });
  });

  it("refuses stale words even when the clip moved on while saving", async () => {
    world.current = clipRow({ version: 4 });
    world.beforeWrite = () => writeConcurrently({}); // someone saved version 5 meanwhile
    const res = await putClip({ content: "old words", ...TO_CLIP_ROW, baseVersion: 4 });
    expect(res.status).toBe(409);
    expect(world.updates).toHaveLength(1);
  });

  it("refuses words as stale when the clip is made again while saving", async () => {
    world.current = clipRow({ version: 4 });
    world.beforeWrite = () => {
      // Deleted and made again meanwhile, at the version the text was typed on.
      world.current = clipRow({
        id: "made again",
        version: 4,
        created_at: "2026-01-02T00:00:00.000Z",
      });
    };
    const body = { content: "old words", ...TO_CLIP_ROW, baseVersion: 4 };
    await expectRefusal(
      putClip({ ...body, baseCreatedAt: world.current.created_at }),
      409,
      "stale",
    );
    expect(world.updates).toHaveLength(1);
  });

  it("moves the clip past a version with conditions alone, changing nothing else", async () => {
    world.current = clipRow({ version: 5 });
    const at = world.current.created_at;
    const fence = { mustExist: true, baseVersion: 5, baseCreatedAt: at, expectKeyId: null };
    expect((await putClip(fence)).status).toBe(200);
    expect(world.updateFilters[0]).toMatchObject({ version: 5 });
    expect(world.updates[0]).toEqual({ version: 6 });

    world.current = clipRow({ version: 5 });
    await expectRefusal(putClip({ ...fence, baseVersion: 4 }), 409, "stale");
    await expectRefusal(putClip({ ...fence, expectKeyId: KEY_ID }), 409, "encryption");
    expect(world.updates).toHaveLength(1);
  });
});

describe("PUT /api/clip with a text save naming its key's id", () => {
  const KEY_ID_A = "AAAAAAAAAAAAAAAAAAAAAA==";
  const KEY_ID_B = "BBBBBBBBBBBBBBBBBBBBBB==";
  // Sent proving the clip's key, which a save of its text needs.
  const save = (expectKeyId: string | null) =>
    putClip({ ...TO_CLIP_ROW, content: "x", expectKeyId }, { headers: proofHeaders(true) });

  it.each([
    ["another key", clipRow({ ...IN_SLOTS, key_id: KEY_ID_B }), KEY_ID_A],
    ["no key, to an encrypted clip", clipRow({ ...IN_SLOTS, key_id: KEY_ID_A }), null],
  ])("refuses words encrypted with %s", async (_case, clip, keyId) => {
    world.current = clip;
    const res = await save(keyId);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toEqual([]);
  });

  it("checks the key id again when the clip changed while saving", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID_A, version: 4 });
    world.beforeWrite = () => writeConcurrently({ key_id: KEY_ID_B }); // the passphrase changed
    const res = await save(KEY_ID_A);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toHaveLength(1);
  });
});

describe("PUT /api/clip with the text's CRDT state", () => {
  const state = "c3RhdGU=";

  it("creates a clip with the state sent, or none", async () => {
    world.current = null;
    await putClip({ content: "hi", state });
    expect(world.current).toMatchObject({ crdt_state: state });
    world.current = null;
    await putClip({ content: "hi" });
    expect(world.current).toMatchObject({ crdt_state: null });
    expect(world.inserts).toMatchObject([{ crdt_state: state }, { crdt_state: null }]);
  });

  it("stores the state with its text, over the version it merged", async () => {
    world.current = clipRow({ version: 4 });
    const res = await putClip({ content: "merged", state, ...TO_CLIP_ROW, baseVersion: 4 });
    expect(res.status).toBe(200);
    expect(world.updates[0]).toMatchObject({ content: "merged", crdt_state: state });
    expect(world.updateFilters[0]).toMatchObject({ version: 4 });
  });

  it("refuses a state that didn't merge the clip's latest, as stale", async () => {
    world.current = clipRow({ version: 5 });
    const res = await putClip({ content: "x", state, ...TO_CLIP_ROW, baseVersion: 4 });
    await expectRefusal(Promise.resolve(res), 409, "stale");
    expect(world.updates).toEqual([]);
  });

  it("clears the state when text is saved without one, so no client trusts it", async () => {
    world.current = clipRow({ crdt_state: state });
    await putClip({ content: "replaced", ...TO_CLIP_ROW });
    expect(world.updates[0]).toMatchObject({ content: "replaced", crdt_state: null });
  });

  it("clears the state when a create without one finds the clip made, keeping only the text", async () => {
    world.current = clipRow({ crdt_state: state });
    await putClip({ content: "for a new clip" });
    expect(world.updates[0]).toMatchObject({ content: "for a new clip", crdt_state: null });
  });

  it("refuses a create with a state that finds the clip made, as stale, so it merges first", async () => {
    world.current = clipRow({ crdt_state: state });
    await expectRefusal(putClip({ content: "for a new clip", state: "b3RoZXI=" }), 409, "stale");
    expect(world.updates).toEqual([]);
  });

  it("leaves the state alone when only a setting changes", async () => {
    world.owner = true;
    world.current = clipRow({ crdt_state: state });
    await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(world.updates[0]).not.toHaveProperty("crdt_state");
  });

  it.each([
    ["without baseVersion on an update", { content: "x", state, ...TO_CLIP_ROW }, "baseVersion"],
    ["without content", { state, ...TO_CLIP_ROW, baseVersion: 1 }, "only with content"],
    ["that isn't base64", { content: "x", state: "not base64!" }, "must be base64"],
    [
      "over the largest encrypted state",
      { content: "x", state: "A".repeat(MAX_STORED_CRDT_STATE_BYTES + 1) },
      "too large",
    ],
    [
      "vector without the state",
      { content: "x", ...TO_CLIP_ROW, snapshot: "AQID" },
      "only with state",
    ],
  ])("refuses a state %s", async (_, body, error) => {
    const res = await putClip(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(error);
    expect([...world.inserts, ...world.updates]).toEqual([]);
  });

  it("takes the largest encrypted state", async () => {
    world.current = null;
    const largest = "A".repeat(MAX_STORED_CRDT_STATE_BYTES);
    expect((await putClip({ content: "x", state: largest })).status).toBe(201);
  });
});
