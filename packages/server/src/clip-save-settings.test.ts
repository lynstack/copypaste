import { LIVE_FILE_CASES } from "@copypaste/core/live-file-cases";
import type * as DbModule from "@copypaste/db/queries";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  clipRow,
  expectRefusal,
  fileRow,
  TO_CLIP_ROW,
  UNDER_LINK,
  UNDER_PASSPHRASE,
} from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";

const NOW = Date.parse("2026-03-01T00:00:00.000Z");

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

beforeEach(resetWorld);

describe("PUT /api/clip changing a setting", () => {
  it("counts a burn-after-read change that sets the value it had, so an older one can't land after", async () => {
    world.owner = true;
    world.current = clipRow({ burn_after_read: true, burn_version: 3 });
    await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 3,
    });
    expect(world.updates).toEqual([expect.objectContaining({ burn_version: 4 })]);
  });

  it("tells a stranger on a sealed clip only that it may not edit, whatever the setting's version", async () => {
    world.current = clipRow({ burn_after_read: true, burn_version: 3 });
    const res = await putClip({
      burnAfterRead: false,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 2,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "deniedEdit" });
  });

  it("refuses a baseBurnVersion sent without a burn-after-read change", async () => {
    expect((await putClip({ content: "x", ...TO_CLIP_ROW, baseBurnVersion: 1 })).status).toBe(400);
  });

  it("refuses a burn-after-read change chosen on an older version, saying it is stale", async () => {
    world.owner = true;
    world.current = clipRow({ version: 5 });
    const res = await putClip({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
      baseVersion: 4,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "stale" });
    expect(world.updates).toEqual([]);
  });

  it("refuses a stranger sending burn-after-read even as it is, since every change counts", async () => {
    world.current = clipRow({ burn_after_read: false });
    const asItIs = {
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      burnAfterRead: false,
      baseBurnVersion: 0,
    };
    await expectRefusal(putClip(asItIs), 403, "deniedChangeBurn");
    expect(world.updates).toEqual([]);
    world.owner = true;
    expect((await putClip(asItIs)).status).toBe(200);
  });

  it("stores the iteration count with the key it belongs to", async () => {
    world.current = null;
    const create = {
      content: "c",
      encrypted: true,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      keyCheck: SAVE_CASE.keyCheck,
    };
    await putClip({ ...create, keyKind: "passphrase", kdfIterations: 600_000 });
    expect(world.inserts.at(-1)).toMatchObject({
      key_kind: "passphrase",
      kdf_iterations: 600_000,
      key_check: SAVE_CASE.keyCheck,
    });

    world.current = clipRow();
    world.owner = true;
    const named = { baseCreatedAt: world.current.created_at, mustExist: true };
    await putClip({ ...create, keyKind: "passphrase", kdfIterations: 600_000, ...named });
    expect(world.updates.at(-1)).toMatchObject({
      key_kind: "passphrase",
      kdf_iterations: 600_000,
      key_check: SAVE_CASE.keyCheck,
    });
  });

  it("moves a clip from a passphrase's key to a link's, its count gone with it, and a text saved under it leaves both", async () => {
    world.owner = true;
    world.current = clipRow(UNDER_PASSPHRASE);
    const named = { baseCreatedAt: world.current.created_at, mustExist: true };
    const toLink = { encrypted: true, salt: SAVE_CASE.newSalt, keyKind: "link" } as const;
    await putClip({ content: "c", keyCheck: SAVE_CASE.keyCheck, ...toLink, ...named });
    expect(world.updates.at(-1)).toMatchObject({
      salt: SAVE_CASE.newSalt,
      key_kind: "link",
      kdf_iterations: null,
    });

    world.current = clipRow(UNDER_LINK);
    await putClip({ content: "c", expectSalt: SAVE_CASE.salt, ...named });
    expect(world.updates.at(-1)).not.toHaveProperty("key_kind");
    expect(world.updates.at(-1)).not.toHaveProperty("kdf_iterations");
  });

  it("keeps the key check with the key: through a text saved under it, gone with encryption", async () => {
    world.owner = true;
    const keyed = { encrypted: true, salt: SAVE_CASE.salt, key_check: SAVE_CASE.keyCheck };
    world.current = clipRow(keyed);
    const named = { baseCreatedAt: world.current.created_at, mustExist: true };
    await putClip({ content: "c", expectSalt: SAVE_CASE.salt, ...named });
    expect(world.updates.at(-1)).toMatchObject({ key_check: SAVE_CASE.keyCheck });

    world.current = clipRow(keyed);
    await putClip({ content: "plain", encrypted: false, expectSalt: SAVE_CASE.salt, ...named });
    expect(world.updates.at(-1)).toMatchObject({ encrypted: false, salt: null, key_check: null });
  });

  it("takes no key check sent beside the clip's own key, which isn't a change of key", async () => {
    world.owner = false;
    world.current = clipRow({ ...UNDER_PASSPHRASE, key_check: "old" });
    const res = await putClip({
      encrypted: true,
      salt: SAVE_CASE.salt,
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: "B".repeat(64),
      expectSalt: SAVE_CASE.salt,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
    });
    expect(res.status).toBe(200);
    expect(world.updates.at(-1)).toMatchObject({ key_check: "old" });
  });

  it.each([
    ["a link's key, as it is", 200, { keyKind: "link" }],
    ["a passphrase's key, which it isn't", 403, { keyKind: "passphrase", kdfIterations: 600_000 }],
  ] as const)(
    "takes a reader's text naming the clip's salt and %s: %i",
    async (_case, status, named) => {
      world.owner = false;
      world.current = clipRow(UNDER_LINK);
      const res = await putClip({
        content: "c",
        encrypted: true,
        salt: SAVE_CASE.salt,
        keyCheck: SAVE_CASE.keyCheck,
        ...named,
        expectSalt: SAVE_CASE.salt,
        baseCreatedAt: world.current.created_at,
        mustExist: true,
      });
      expect(res.status).toBe(status);
      // The clip's own key, so the kind stored with it stays.
      if (status === 200) expect(world.updates.at(-1)).not.toHaveProperty("key_kind");
      else expect(world.updates).toEqual([]);
    },
  );

  it("refuses a new key for an encrypted clip without new content, which would leave it unreadable", async () => {
    world.owner = true;
    world.current = clipRow({ encrypted: true, salt: "AAAAAAAAAAAAAAAAAAAAAA==" });
    const res = await putClip({
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      encrypted: true,
      salt: "BBBBBBBBBBBBBBBBBBBBBB==",
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Content is required when changing encryption" });
    expect(world.updates).toEqual([]);
  });

  it("clears a decrypted clip's key kind and count, as it has no key", async () => {
    world.owner = true;
    world.current = clipRow({
      encrypted: true,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      key_check: "AAAAAAAAAAAAAAAAAAAAAA==",
      key_kind: "passphrase",
      kdf_iterations: 600_000,
    });
    await putClip({
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      content: "plain",
      encrypted: false,
    });
    expect(world.updates.at(-1)).toMatchObject({
      encrypted: false,
      salt: null,
      key_check: null,
      key_kind: null,
      kdf_iterations: null,
    });
  });

  it("refuses with 409 when the database finds a file registered after the check", async () => {
    world.owner = true;
    world.updateRefusal = { reason: "Files block it", code: "filesBlockEncryption" };
    const res = await putClip({
      baseCreatedAt: clipRow().created_at,
      mustExist: true,
      content: "c",
      encrypted: true,
      salt: "AAAAAAAAAAAAAAAAAAAAAA==",
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "Remove attached files before changing encryption",
      code: "filesBlockEncryption",
    });
    expect(world.announced).toEqual([]);
  });

  it.each(LIVE_FILE_CASES)(
    "with a file $when, refuses turning encryption on before the database: $live",
    async ({ uploaded, confirmByMs, expiresAtMs, live }) => {
      vi.useFakeTimers({ now: NOW });
      world.owner = true;
      const at = (ms: number) => new Date(NOW + ms).toISOString();
      const expires_at = expiresAtMs === null ? null : at(expiresAtMs);
      const file = fileRow({ uploaded, confirm_by: at(confirmByMs), expires_at });
      world.current = clipRow({ clip_files: [file] });
      const res = putClip({
        baseCreatedAt: clipRow().created_at,
        mustExist: true,
        content: "c",
        encrypted: true,
        salt: "AAAAAAAAAAAAAAAAAAAAAA==",
        keyKind: "passphrase",
        kdfIterations: 600_000,
        keyCheck: SAVE_CASE.keyCheck,
      });
      if (live) {
        await expectRefusal(res, 409, "filesBlockEncryption");
        expect(world.updates).toEqual([]);
      } else {
        expect((await res).status).toBe(200);
        expect(world.current).toMatchObject({ encrypted: true });
      }
    },
  );

  it("refuses with a bare 409 when the database names no refusal this server knows", async () => {
    world.owner = true;
    world.updateRefusal = { reason: "Something else", code: null };
    const res = await putClip({
      baseCreatedAt: clipRow().created_at,
      mustExist: true,
      content: "c",
      burnAfterRead: true,
      baseBurnVersion: 0,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Something else" });
  });
});
