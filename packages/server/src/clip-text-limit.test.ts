import { sealedBase64Bytes } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, expectRefusal, TO_CLIP_ROW } from "./test/clip-fixtures.ts";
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

const SALT = "AAAAAAAAAAAAAAAAAAAAAA==";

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
      salt: SALT,
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
      createOnly: true,
    };
    expect((await putClip(body)).status).toBe(201);
  });

  it("takes the ciphertext of the largest text for an encrypted clip", async () => {
    world.current = clipRow({ encrypted: true, salt: SALT });
    const res = await putClip({ content: ciphertext, ...TO_CLIP_ROW, expectSalt: SALT });
    expect(res.status).toBe(200);
  });

  it("refuses ciphertext of more than the largest text", async () => {
    world.current = clipRow({ encrypted: true, salt: SALT });
    const res = await putClip({ content: `${ciphertext}AAAA`, ...TO_CLIP_ROW, expectSalt: SALT });
    expect(res.status).toBe(413);
  });

  it("refuses plain text over the limit when encryption is turned off", async () => {
    world.owner = true;
    world.current = clipRow({ encrypted: true, salt: SALT });
    const res = await putClip({
      content: plainOver,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      encrypted: false,
    });
    expect(res.status).toBe(413);
    expect(world.updates).toEqual([]);
  });

  it("checks the limit again when the clip changed while saving", async () => {
    // A save without expectSalt is last-write-wins: it lands on whatever the clip became.
    world.current = clipRow({ encrypted: true, salt: SALT, version: 4 });
    world.beforeWrite = () => writeConcurrently({ encrypted: false, salt: null });
    expect((await putClip({ content: plainOver, ...TO_CLIP_ROW })).status).toBe(413);
    expect(world.updates).toHaveLength(1);
  });
});
