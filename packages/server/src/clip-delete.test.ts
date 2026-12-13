import { uploadPathOf } from "@copypaste/core/files";
import type * as DbModule from "@copypaste/db/queries";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { MAX_CHANGE_ATTEMPTS } from "./fresh-clip.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  expectRefusal,
  fileRow,
  IN_SLOTS,
  keyed,
  pendingFileRow,
  proofHeaders,
  SENT_KEY,
} from "./test/clip-fixtures.ts";
import {
  queueAsRegistered,
  resetWorld,
  uploadObjectDue,
  world,
  writeConcurrently,
} from "./test/clip-route-world.ts";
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
const { removeClip } = createApiRoutes(deps);

const route = { slug: "my-clip" };
/** Names the clip the page shows, as every change to one does. */
const SHOWN = { [CLIP_CREATED_AT_HEADER]: clipRow().created_at };

beforeEach(resetWorld);

describe("DELETE /api/clip", () => {
  const remove = () => callRoute(removeClip, route, { method: "DELETE", headers: keyed(SHOWN) });

  it("deletes nothing for a key's proof its creator replaced while the delete was checked", async () => {
    world.current = clipRow(IN_SLOTS);
    // The creator's new key is applied between the delete's check and its write.
    world.beforeWrite = () =>
      writeConcurrently({ key_id: SAVE_CASE.newKeyId, write_proof_hash: hashSecret("new") });
    const headers = keyed({ ...SHOWN, ...proofHeaders(true) });
    await expectRefusal(
      callRoute(removeClip, route, { method: "DELETE", headers }),
      403,
      "keyRequired",
    );
    expect(world.authorized).toEqual([{ write: "delete", burn: false, key: SENT_KEY }]);
    expect(world.current).toMatchObject({ key_id: SAVE_CASE.newKeyId });
    expect(world.announced).toEqual([]);
  });

  it("deletes the clip, its files' objects left queued, on a host without a file store", async () => {
    world.owner = true;
    world.hasFileStore = false;
    const stored = fileRow();
    world.current = clipRow({ clip_files: [stored] });
    expect((await remove()).status).toBe(200);
    expect(world.current).toBeNull();
    expect(world.deletedObjects).toEqual([]);
    expect(world.queuedObjects.has(stored.storage_path)).toBe(true);
  });

  it("deletes its files' objects at once, a pending upload's left queued for its link", async () => {
    world.owner = true;
    const stored = fileRow();
    const pendingId = "33333333-3333-4333-8333-333333333333";
    const pending = pendingFileRow({
      id: pendingId,
      storage_path: `${clipRow().id}/${pendingId}`,
    });
    world.current = clipRow({ clip_files: [stored, pending] });
    queueAsRegistered(pending);
    expect((await remove()).status).toBe(200);
    expect(world.deletedObjects.map(({ keys }) => keys)).toEqual([[stored.storage_path]]);
    expect(world.queuedObjects.has(stored.storage_path)).toBe(false);
    expect(world.queuedObjects.get(uploadPathOf(pending.storage_path))).toEqual(
      uploadObjectDue(pending),
    );
  });

  it("authorizes again when the clip changed, refusing a stranger once it burns", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true }); // the creator did
    await expectRefusal(remove(), 403, "deniedDelete");
    expect(world.authorized).toEqual([{ write: "delete", burn: false, key: SENT_KEY }]);
    expect(world.current).toMatchObject({ burn_after_read: true });
    expect(world.announced).toEqual([]);
  });

  it("gives up with 503 when the clip keeps changing", async () => {
    world.owner = true;
    const keepFlipping = () => {
      writeConcurrently({ burn_after_read: world.current?.burn_after_read === false });
      world.beforeWrite = keepFlipping;
    };
    world.beforeWrite = keepFlipping;
    await expectRefusal(remove(), 503, "busy");
    expect(world.authorized).toHaveLength(MAX_CHANGE_ATTEMPTS);
    expect(world.current).toMatchObject({ id: clipRow().id });
    expect(world.announced).toEqual([]);
  });

  it("refuses a clip named by something that isn't a time, deleting nothing", async () => {
    const headers = keyed({ [CLIP_CREATED_AT_HEADER]: "yesterday" });
    expect((await callRoute(removeClip, route, { method: "DELETE", headers })).status).toBe(400);
    expect(world.authorized).toEqual([]);
  });

  it("refuses a delete that names no clip, deleting nothing", async () => {
    const res = await callRoute(removeClip, route, { method: "DELETE", headers: keyed() });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `${CLIP_CREATED_AT_HEADER} is required` });
    expect(world.authorized).toEqual([]);
  });

  it("refuses a delete sent with no Idempotency-Key with 400, deleting nothing", async () => {
    const res = await callRoute(removeClip, route, { method: "DELETE", headers: SHOWN });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(world.authorized).toEqual([]);
    expect(world.current).toEqual(clipRow());
  });

  it("says the clip is gone when another request deleted it first", async () => {
    world.beforeWrite = () => (world.current = null);
    await expectRefusal(remove(), 404, "notFound");
    expect(world.announced).toEqual([]);
  });

  describe("sent again under its Idempotency-Key", () => {
    const KEY = "66666666-6666-4666-8666-666666666666";
    const removeOnce = () =>
      callRoute(removeClip, route, {
        method: "DELETE",
        headers: { ...SHOWN, "idempotency-key": KEY },
      });

    it("keeps the key with the deletion", async () => {
      await removeOnce();
      expect(world.authorized).toEqual([{ write: "delete", burn: false, key: KEY }]);
    });

    it("answers a deletion carried out before as it did, though the clip is gone", async () => {
      world.current = null;
      world.applied.set(KEY, { clipId: clipRow().id, kind: "delete", version: null, answer: null });
      expect(await (await removeOnce()).json()).toEqual({ ok: true });
      expect(world.authorized).toEqual([]);
      expect(world.announced).toEqual([]);
    });

    it("answers it when the first copy deleted the clip while this one was checked", async () => {
      world.appliedLookups = [
        null,
        { clipId: clipRow().id, kind: "delete", version: null, answer: null },
      ];
      world.beforeWrite = () => (world.current = null);
      expect(await (await removeOnce()).json()).toEqual({ ok: true });
      expect(world.announced).toEqual([]);
    });

    it.each<[string, Omit<DbModule.AppliedRequest, "clipId">]>([
      ["a change", { kind: "save", version: 2, answer: null }],
      ["a burn", { kind: "reveal", version: null, answer: clipRow() }],
    ])("deletes no less for a key %s was kept under", async (_write, record) => {
      world.applied.set(KEY, { clipId: clipRow().id, ...record });
      expect(await (await removeOnce()).json()).toEqual({ ok: true });
      expect(world.authorized).toEqual([{ write: "delete", burn: false, key: KEY }]);
      expect(world.current).toBeNull();
    });

    it("says the clip is gone to a key that deleted nothing", async () => {
      world.current = null;
      await expectRefusal(removeOnce(), 404, "notFound");
    });
  });
});
