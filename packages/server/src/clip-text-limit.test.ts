import { maxStoredCrdtStateBytes, sealedBase64Bytes } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { PASSPHRASE_SLOT, SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  clipRow,
  expectRefusal,
  IN_SLOTS,
  proofHeaders,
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

beforeEach(resetWorld);

describe("PUT /api/clip by the site's text limit, on the plaintext", () => {
  const { maxTextBytes } = TEST_SITE_LIMITS;
  const plainAt = "x".repeat(maxTextBytes);
  const plainOver = "x".repeat(maxTextBytes + 1);
  // Base64 is ASCII: one byte per character, like the ciphertext of the site's largest text.
  const ciphertext = "A".repeat(sealedBase64Bytes(maxTextBytes));

  it("takes plain text at the limit", async () => {
    expect((await putClip({ content: plainAt, ...TO_CLIP_ROW })).status).toBe(200);
  });

  it("refuses plain text over the limit when creating", async () => {
    world.current = null;
    await expectRefusal(putClip({ content: plainOver, createOnly: true }), 413, "tooLarge");
    expect(world.inserts).toEqual([]);
  });

  it("refuses plain text over the limit when updating", async () => {
    expect((await putClip({ content: plainOver, ...TO_CLIP_ROW })).status).toBe(413);
    expect(world.updates).toEqual([]);
  });

  it("takes the ciphertext of the largest text when creating an encrypted clip", async () => {
    world.current = null;
    const body = {
      content: ciphertext,
      encrypted: true,
      keyId: KEY_ID,
      keySlots: [PASSPHRASE_SLOT],
      keyProof: SAVE_CASE.keyProof,
      entryKey: SAVE_CASE.entryKey,
      createOnly: true,
    };
    expect((await putClip(body)).status).toBe(201);
  });

  // Sent proving the clip's key, which a save of its text needs.
  const withKey = { headers: proofHeaders(true) };

  it("takes the ciphertext of the largest text for an encrypted clip", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID });
    const body = { content: ciphertext, ...TO_CLIP_ROW, expectKeyId: KEY_ID };
    expect((await putClip(body, withKey)).status).toBe(200);
  });

  it("refuses ciphertext of more than the largest text", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID });
    const body = { content: `${ciphertext}AAAA`, ...TO_CLIP_ROW, expectKeyId: KEY_ID };
    expect((await putClip(body, withKey)).status).toBe(413);
  });

  it("checks the limit again when the clip changed while saving", async () => {
    // A save without expectKeyId is last-write-wins: it commits over whatever the clip became.
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID, version: 4 });
    world.beforeWrite = () =>
      writeConcurrently({ encrypted: false, key_id: null, write_proof_hash: null });
    expect((await putClip({ content: plainOver, ...TO_CLIP_ROW }, withKey)).status).toBe(413);
    expect(world.updates).toHaveLength(1);
  });
});

describe("PUT /api/clip by the site's cap on a clip's CRDT state", () => {
  const largest = "A".repeat(maxStoredCrdtStateBytes(TEST_SITE_LIMITS));
  const over = `${largest}AAAA`;

  it("takes the largest state when creating, and refuses a larger one", async () => {
    world.current = null;
    await expectRefusal(putClip({ content: "x", state: over }), 413, "tooLarge");
    expect(world.inserts).toEqual([]);
    expect((await putClip({ content: "x", state: largest })).status).toBe(201);
  });

  it("takes the largest state when updating, and refuses a larger one", async () => {
    const update = { content: "x", ...TO_CLIP_ROW, baseVersion: clipRow().version };
    await expectRefusal(putClip({ ...update, state: over }), 413, "tooLarge");
    expect(world.updates).toEqual([]);
    expect((await putClip({ ...update, state: largest })).status).toBe(200);
  });
});
