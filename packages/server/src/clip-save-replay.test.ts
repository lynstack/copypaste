import type * as DbModule from "@copypaste/db/queries";
import { randomOwnerToken } from "@copypaste/protocol/api";
import { SAVE_CASE } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  IN_SLOTS,
  proofHeaders,
  clipRow,
  expectRefusal,
  fileRow,
  pendingFileRow,
  SHOWN_FILE,
  TO_CLIP_ROW,
} from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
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

beforeEach(resetWorld);

describe("PUT /api/clip sent again under its Idempotency-Key", () => {
  const KEY = "66666666-6666-4666-8666-666666666666";
  const token = randomOwnerToken();
  const putOnce = (body: object, key = KEY) =>
    putClip(body, { ownerToken: token, headers: { "idempotency-key": key } });
  /** The record of the create that made the clip. */
  const landed = (over: Partial<{ clipId: string }> = {}) => ({
    clipId: clipRow().id,
    kind: "create" as const,
    version: 1,
    answer: null,
    ...over,
  });
  /** The record of a change that moved the clip to its version 2. */
  const changed = (over: Partial<{ clipId: string }> = {}) => ({
    clipId: clipRow().id,
    kind: "save" as const,
    version: 2,
    answer: null,
    ...over,
  });
  beforeEach(() => {
    world.owner = true;
  });

  it("keeps the key with the clip it creates", async () => {
    world.current = null;
    expect((await putOnce({ content: "hello", createOnly: true })).status).toBe(201);
    expect(world.applied.get(KEY)).toEqual(landed());
  });

  it("keeps the key with the change it makes", async () => {
    await putOnce({
      burnAfterRead: true,
      baseCreatedAt: clipRow().created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(world.updates).toHaveLength(1);
    expect(world.applied.get(KEY)).toEqual(changed());
  });

  /** The clip's files as a load shows them: only those uploaded. */
  const files = [fileRow(), pendingFileRow({ id: "pending" })];
  const shownFiles = [SHOWN_FILE];

  it("answers a create carried out before as it did, with the clip as it is now", async () => {
    world.current = clipRow({ version: 3, content: "edited since", clip_files: files });
    world.applied.set(KEY, landed());
    const res = await putOnce({ content: "hello", createOnly: true });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ created: true, ownerToken: token });
    expect(body.clip).toMatchObject({
      content: "edited since",
      version: 3,
      isOwner: true,
      files: shownFiles,
    });
    expect(world.inserts).toHaveLength(0);
    expect(world.updates).toHaveLength(0);
  });

  it("loads a create carried out before for the key's proof it sends, which renews it", async () => {
    world.current = clipRow(IN_SLOTS);
    world.applied.set(KEY, landed());
    const res = await putClip(
      { content: "hello", createOnly: true },
      { ownerToken: token, headers: { "idempotency-key": KEY, ...proofHeaders(true) } },
    );
    expect(res.status).toBe(201);
    expect(world.renewedFor).toEqual([[hashSecret(SAVE_CASE.keyProof)]]);
  });

  it.each([
    ["to anyone but its creator", () => (world.owner = false)],
    ["once the name holds another clip", () => world.applied.set(KEY, landed({ clipId: "other" }))],
    ["under a key it was not carried out under", () => world.applied.clear()],
  ])("says the name is taken to a create sent again %s", async (_case, arrange) => {
    world.applied.set(KEY, landed());
    arrange();
    await expectRefusal(putOnce({ content: "hello", createOnly: true }), 409, "nameTaken");
  });

  it("answers a change carried out before with the clip as it is now, changing nothing", async () => {
    world.current = clipRow({
      burn_after_read: true,
      burn_version: 2,
      version: 4,
      clip_files: files,
    });
    world.applied.set(KEY, changed());
    const res = await putOnce({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      created: false,
      replayed: true,
      clip: { version: 4, burnVersion: 2, burnAfterRead: true, isOwner: true, files: shownFiles },
    });
    expect(world.updates).toHaveLength(0);
    expect(world.announced).toHaveLength(0);
  });

  it("carries out a change under a key a change of the expiry's record is under", async () => {
    world.applied.set(KEY, { ...changed(), kind: "change_expiry" });
    const res = await putOnce({
      burnAfterRead: true,
      baseCreatedAt: clipRow().created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(await res.json()).not.toHaveProperty("replayed");
    expect(world.updates).toHaveLength(1);
  });

  // [the change retried, whether it proves the key, the status the retry gets]
  it.each([
    ["text, without the key's proof", { content: "x" }, false, 403],
    ["text, proving the key", { content: "x" }, true, 200],
    [
      "burn-after-read alone, without the key's proof",
      { burnAfterRead: true, baseBurnVersion: 0 },
      false,
      200,
    ],
  ])(
    "answers its creator's %s to an encrypted clip as its first",
    async (_, change, proves, status) => {
      world.current = clipRow({ ...IN_SLOTS, version: 4 });
      world.applied.set(KEY, changed());
      const body = { ...change, baseCreatedAt: world.current.created_at, mustExist: true };
      const res = await putClip(body, {
        ownerToken: token,
        headers: { "idempotency-key": KEY, ...proofHeaders(proves) },
      });
      expect(res.status).toBe(status);
      expect(world.updates).toEqual([]);
    },
  );

  it("answers it again when the first copy landed while this one was checked", async () => {
    world.current = clipRow({ burn_after_read: true, burn_version: 1 });
    // Not carried out when first looked up; carried out by the time the refusal is checked.
    world.appliedLookups = [null, changed()];
    const res = await putOnce({
      burnAfterRead: true,
      baseCreatedAt: world.current.created_at,
      mustExist: true,
      baseBurnVersion: 0,
    });
    expect(await res.json()).toMatchObject({ replayed: true });
  });

  it("refuses a change sent again on a clip made since under the name", async () => {
    world.applied.set(KEY, changed({ clipId: "other" }));
    const res = putOnce({
      burnAfterRead: true,
      mustExist: true,
      baseBurnVersion: 0,
      baseCreatedAt: "2025-01-01T00:00:00.000Z",
    });
    await expectRefusal(res, 409, "replaced");
  });

  it("refuses a key that isn't a UUID", async () => {
    expect((await putOnce({ content: "x", ...TO_CLIP_ROW }, "not-a-key")).status).toBe(400);
  });
});
