import { maxStoredCrdtStateBytes, sealedBase64Bytes } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import type { WholeClip } from "@copypaste/db/rows";
import { CLIP_CREATED_AT_HEADER, IDEMPOTENCY_KEY_HEADER } from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { UNKNOWN_ADDRESS } from "@copypaste/protocol/client-address";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { hashSecret } from "./hashed-secret.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  fileRow,
  IN_SLOTS,
  proofHeaders,
  SHOWN_FILE,
  SLOT_ROWS,
} from "./test/clip-fixtures.ts";
import { resetWorld, spentKey, world } from "./test/clip-route-world.ts";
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
const { addKeySlot, rekeyClip } = createApiRoutes(deps);

const KEY = "77777777-7777-4777-8777-777777777777";
const PASSPHRASE_ROW = defined(SLOT_ROWS[0]);
const LINK_ROW = defined(SLOT_ROWS[1]);
const NEW_KEY_ID = SAVE_CASE.newKeyId;
const changed = { event: "changed", payload: {} };

/** The clip kinds a key write may find, as rows. */
const KINDS = {
  plain: {},
  encrypted: IN_SLOTS,
} satisfies Record<string, Partial<WholeClip>>;

/** Each requester, its owner token and its key's proof. */
const REQUESTERS = {
  "a stranger": { owner: false, proves: false },
  "a stranger with the key": { owner: false, proves: true },
  "the creator": { owner: true, proves: false },
  "the creator with the key": { owner: true, proves: true },
} as const;
type Who = keyof typeof REQUESTERS;

/**
 * Sends `body` to `route` as `who`, about the clip under the name, once under `key` (`KEY`, or
 * none for null).
 */
function send(
  route: typeof addKeySlot,
  body: unknown,
  { proves = true, createdAt = SAVE_CASE.createdAt as string, key = KEY as string | null } = {},
) {
  const headers = {
    [CLIP_CREATED_AT_HEADER]: createdAt,
    ...(key === null ? {} : { [IDEMPOTENCY_KEY_HEADER]: key }),
    ...proofHeaders(proves),
  };
  return callRoute(route, { slug: "my-clip" }, { body, headers });
}

/** What the route responded with: "ok", or the refusal's code (status 400: "invalid"). */
async function outcomeOf(res: Response) {
  const answer = (await res.json()) as { code?: string };
  if (res.ok) return "ok";
  return answer.code ?? `invalid ${res.status}`;
}

beforeEach(() => {
  resetWorld();
  world.owner = true;
});

describe("POST /api/clip/key-slots", () => {
  const newLink = { ...LINK_SLOT, slotId: "88888888-8888-4888-8888-888888888888" };
  const adding = { expectKeyId: SAVE_CASE.keyId, slot: newLink };

  // [requester, clip kind, outcome]
  it.each<[Who, keyof typeof KINDS, string]>([
    ["a stranger", "encrypted", "deniedChangeEncryption"],
    ["a stranger with the key", "encrypted", "deniedChangeEncryption"],
    ["the creator", "encrypted", "keyRequired"],
    ["the creator with the key", "encrypted", "ok"],
    ["a stranger with the key", "plain", "deniedChangeEncryption"],
    // Owned, the clip of no slots is refused by the database, as one under another key.
    ["the creator with the key", "plain", "encryption"],
  ])("answers %s on a %s clip: %s", async (who, kind, outcome) => {
    const { owner, proves } = REQUESTERS[who];
    world.owner = owner;
    world.current = clipRow(KINDS[kind]);
    const found = world.current;
    expect(await outcomeOf(await send(addKeySlot, adding, { proves }))).toBe(outcome);
    if (outcome !== "ok") {
      expect(world.current).toEqual(found);
      expect(world.announced).toEqual([]);
    }
  });

  it("refuses a slot sent with no Idempotency-Key with 400, adding none", async () => {
    world.current = clipRow(IN_SLOTS);
    const res = await send(addKeySlot, adding, { key: null });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(world.authorized).toEqual([]);
    expect(world.current).toEqual(clipRow(IN_SLOTS));
  });

  it("adds the slot under the clip's key, moves its version on and tells its devices", async () => {
    world.current = clipRow({ ...IN_SLOTS, clip_files: [fileRow()] });
    const res = await send(addKeySlot, adding);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({
      version: 2,
      isOwner: true,
      keySlots: [PASSPHRASE_SLOT, LINK_SLOT, newLink],
      files: [SHOWN_FILE],
    });
    expect(world.authorized).toEqual([{ write: "addKeySlot", burn: false, key: KEY }]);
    expect(world.applied.get(KEY)).toEqual({
      clipId: clipRow().id,
      kind: "add_key_slot",
      version: 2,
      answer: null,
    });
    expect(world.announced).toEqual([changed]);
    expect(world.announcedTo).toEqual([
      // Encrypted before the change: its notices hear it too.
      { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: true } },
    ]);
  });

  // [case, the clip's slots, the slot added, the refusal]
  it.each([
    [
      "a second passphrase's slot",
      [PASSPHRASE_ROW],
      { ...PASSPHRASE_SLOT, slotId: newLink.slotId },
    ],
    [
      "a link's slot past the most",
      Array.from({ length: 8 }, (_, i) => ({
        ...LINK_ROW,
        slot_id: `99999999-9999-4999-8999-${String(i).padStart(12, "0")}`,
      })),
      newLink,
    ],
  ])("refuses %s as keySlotsFull, adding nothing", async (_, slots, slot) => {
    world.current = clipRow({ ...IN_SLOTS, clip_key_slots: slots });
    const found = world.current;
    const res = await send(addKeySlot, { ...adding, slot });
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("keySlotsFull");
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });

  it("refuses a slot under a key the clip no longer has as encryption", async () => {
    world.current = clipRow(IN_SLOTS);
    const res = await send(addKeySlot, { ...adding, expectKeyId: NEW_KEY_ID });
    expect(await outcomeOf(res)).toBe("encryption");
  });

  it("refuses a slot for a clip deleted while adding it as notFound", async () => {
    world.current = clipRow(IN_SLOTS);
    world.beforeWrite = () => (world.current = null);
    expect(await outcomeOf(await send(addKeySlot, adding))).toBe("notFound");
    expect(world.announced).toEqual([]);
  });

  it("checks again a clip whose burn-after-read changed while adding, and adds it then", async () => {
    world.current = clipRow(IN_SLOTS);
    world.beforeWrite = () => {
      if (world.current) world.current = { ...world.current, burn_after_read: true };
    };
    expect(await outcomeOf(await send(addKeySlot, adding))).toBe("ok");
    expect(world.authorized.map((w) => w.burn)).toEqual([false, true]);
  });

  it("refuses a slot asked for on a clip made again under the name as replaced", async () => {
    world.current = clipRow(IN_SLOTS);
    const res = await send(addKeySlot, adding, { createdAt: SAVE_CASE.otherCreatedAt });
    expect(await outcomeOf(res)).toBe("replaced");
    expect(world.authorized).toEqual([]);
  });

  it("answers a copy that waited while its first added the slot with the clip as it is now", async () => {
    world.current = clipRow(IN_SLOTS);
    // The first copy commits, and keeps its record, after this one looked for it.
    world.beforeWrite = () => {
      const { current } = world;
      if (current) world.current = { ...current, version: 2 };
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "add_key_slot",
        version: 2,
        answer: null,
      });
    };
    const res = await send(addKeySlot, adding);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ version: 2 });
    expect(world.announced).toEqual([]);
  });

  it("refuses a slot whose id another request gave the clip, storing nothing", async () => {
    world.current = clipRow(IN_SLOTS);
    const found = world.current;
    const res = await send(addKeySlot, {
      ...adding,
      slot: { ...LINK_SLOT, salt: PASSPHRASE_SLOT.salt },
    });
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("slotTaken");
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });

  it("answers a request sent again with the clip as it is now, adding nothing twice", async () => {
    world.current = clipRow({ ...IN_SLOTS, version: 4, clip_files: [fileRow()] });
    world.applied.set(KEY, {
      clipId: clipRow().id,
      kind: "add_key_slot",
      version: 2,
      answer: null,
    });
    const res = await send(addKeySlot, adding);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ version: 4, files: [SHOWN_FILE] });
    expect(world.authorized).toEqual([]);
    expect(world.announced).toEqual([]);
  });

  it("adds the slot anew for a request sent again once the name holds another clip", async () => {
    world.current = clipRow(IN_SLOTS);
    world.applied.set(KEY, { clipId: "another", kind: "add_key_slot", version: 2, answer: null });
    expect(await outcomeOf(await send(addKeySlot, adding))).toBe("ok");
    expect(world.authorized).toEqual([{ write: "addKeySlot", burn: false, key: KEY }]);
  });

  it("answers a request sent again without the key's proof to its creator, which proved it first", async () => {
    world.current = clipRow(IN_SLOTS);
    world.applied.set(KEY, {
      clipId: clipRow().id,
      kind: "add_key_slot",
      version: 2,
      answer: null,
    });
    expect(await outcomeOf(await send(addKeySlot, adding, { proves: false }))).toBe("ok");
    expect(world.authorized).toEqual([]);
  });

  it("refuses a request sent again by someone no longer its creator", async () => {
    world.owner = false;
    world.current = clipRow(IN_SLOTS);
    world.applied.set(KEY, {
      clipId: clipRow().id,
      kind: "add_key_slot",
      version: 2,
      answer: null,
    });
    expect(await outcomeOf(await send(addKeySlot, adding))).toBe("deniedChangeEncryption");
  });

  it.each([
    ["no slot", { expectKeyId: SAVE_CASE.keyId }],
    ["no key id", { slot: newLink }],
    ["a malformed slot", { ...adding, slot: { ...newLink, wrappedRoot: "AAAA" } }],
  ])("refuses a body with %s as a 400", async (_, body) => {
    world.current = clipRow(IN_SLOTS);
    expect((await send(addKeySlot, body)).status).toBe(400);
    expect(world.authorized).toEqual([]);
  });
});

describe("POST /api/clip/key", () => {
  const FILE_ID = "22222222-2222-4222-8222-222222222222";
  const NEW_PROOF = SAVE_CASE.otherKeyProof;
  /** A new key for the encrypted clip at version 1, its file's key wrapped again. */
  const newKey = {
    keyId: NEW_KEY_ID,
    keyProof: NEW_PROOF,
    entryKey: SAVE_CASE.entryKey,
    keySlots: [LINK_SLOT],
    fileKeys: { [FILE_ID]: SAVE_CASE.wrappedKey },
  };
  const noFiles = { key: { ...newKey, fileKeys: {} } };
  const rekeying = {
    baseVersion: 1,
    expectKeyId: SAVE_CASE.keyId,
    // The slots of `IN_SLOTS`, which the new key's were decided from.
    expectSlotIds: [PASSPHRASE_SLOT.slotId, LINK_SLOT.slotId],
    key: newKey,
    content: "c2VhbGVk",
    state: "c3RhdGU=",
    snapshot: "AQID",
    saveId: SAVE_CASE.saveId,
    links: [] as object[],
  };
  const inSlotsWithFile = () =>
    clipRow({
      ...IN_SLOTS,
      clip_files: [fileRow({ key_id: SAVE_CASE.keyId, wrapped_key: SAVE_CASE.wrappedKey })],
    });

  // [requester, clip kind, outcome]
  it.each<[Who, keyof typeof KINDS, string]>([
    ["a stranger", "encrypted", "deniedChangeEncryption"],
    ["a stranger with the key", "encrypted", "deniedChangeEncryption"],
    ["the creator", "encrypted", "keyRequired"],
    ["the creator with the key", "encrypted", "ok"],
    ["a stranger", "plain", "deniedChangeEncryption"],
    // An unencrypted clip has no key to prove: its creator keys it.
    ["the creator", "plain", "ok"],
  ])("answers %s on a %s clip: %s", async (who, kind, outcome) => {
    const { owner, proves } = REQUESTERS[who];
    world.owner = owner;
    world.current = clipRow(KINDS[kind]);
    const found = world.current;
    const expectSlotIds = found.clip_key_slots.map((s) => s.slot_id);
    const body = { ...rekeying, ...noFiles, expectKeyId: found.key_id, expectSlotIds };
    expect(await outcomeOf(await send(rekeyClip, body, { proves }))).toBe(outcome);
    if (outcome !== "ok") {
      expect(world.current).toEqual(found);
      expect(world.announced).toEqual([]);
    }
  });

  it("refuses a rekey decided from other slots than the clip's as slotsChanged, storing nothing", async () => {
    world.current = clipRow(IN_SLOTS);
    const found = world.current;
    const body = { ...rekeying, ...noFiles, expectSlotIds: [PASSPHRASE_SLOT.slotId] };
    const res = await send(rekeyClip, body, { proves: true });
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("slotsChanged");
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });

  it("refuses a rekey sent with no Idempotency-Key with 400, storing nothing", async () => {
    world.current = inSlotsWithFile();
    const res = await send(rekeyClip, rekeying, { key: null });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(world.current).toEqual(inSlotsWithFile());
    expect(world.announced).toEqual([]);
  });

  it("turns the clip plain and tells its devices on the encrypted clip's channels, notices too", async () => {
    world.current = clipRow(IN_SLOTS);
    const res = await send(rekeyClip, { ...rekeying, key: null, content: "plain" });
    expect(res.status).toBe(200);
    expect(world.current).toMatchObject({ encrypted: false, key_id: null, write_proof_hash: null });
    expect(world.announced).toEqual([changed]);
    // As it was before: a device locked out of it hears it on the notices alone.
    expect(world.announcedTo).toEqual([
      { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: true } },
    ]);
  });

  it("gives the clip its new key, slots, files' keys and text, and tells its devices", async () => {
    world.current = inSlotsWithFile();
    const res = await send(rekeyClip, rekeying);
    expect(res.status).toBe(200);
    const answer = await res.text();
    expect(JSON.parse(answer).clip).toMatchObject({
      version: 2,
      encrypted: true,
      keyId: NEW_KEY_ID,
      keySlots: [LINK_SLOT],
      files: [expect.objectContaining({ id: FILE_ID, wrappedKey: SAVE_CASE.wrappedKey })],
    });
    expect(answer).not.toContain(NEW_PROOF);
    expect(world.current).toMatchObject({
      content: "c2VhbGVk",
      crdt_state: "c3RhdGU=",
      crdt_snapshot: "AQID",
      last_save_id: SAVE_CASE.saveId,
      key_id: NEW_KEY_ID,
      write_proof_hash: hashSecret(NEW_PROOF),
      entry_public_key: SAVE_CASE.entryKey.publicKey,
    });
    expect(world.applied.get(KEY)).toEqual({
      clipId: clipRow().id,
      kind: "rekey",
      version: 2,
      answer: null,
    });
    expect(world.announced).toEqual([changed]);
    expect(world.announcedTo).toEqual([
      // Encrypted before the change: its notices hear it too.
      { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: true } },
    ]);
  });

  it("gives the clip a new link in place of each of its own, kept hashed, the old ones gone", async () => {
    const old = {
      link_id: "77777777-7777-4777-8777-000000000001",
      kind: "read" as const,
      secret: `${"B".repeat(66)}==`,
      key_id: SAVE_CASE.keyId,
    };
    world.current = clipRow({ ...IN_SLOTS, clip_links: [old] });
    const token = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
    const readSlot = `${"C".repeat(78)}==`;
    const linkId = "55555555-5555-4555-8555-000000000000";
    const link = {
      linkId,
      kind: "read",
      token,
      secret: `${"D".repeat(66)}==`,
      readSlot,
      entryKeyMac: null,
    };
    const res = await send(rekeyClip, { ...rekeying, ...noFiles, links: [link] });
    expect(res.status).toBe(200);
    const [given] = world.current.clip_links;
    expect(world.current.clip_links).toEqual([
      { link_id: linkId, kind: "read", secret: link.secret, key_id: NEW_KEY_ID },
    ]);
    expect([...world.linkTokens]).toEqual([[hashSecret(token), given?.link_id]]);
    expect([...world.readSlots]).toEqual([[given?.link_id, readSlot]]);
    // The clip answered names its links, which the next rekey replaces.
    expect((await res.json()).clip.links).toEqual([{ linkId: given?.link_id, kind: "read" }]);
  });

  it("refuses a rekey replacing other links than the clip's as linksChanged, storing nothing", async () => {
    world.current = clipRow(IN_SLOTS);
    const before = world.current;
    const token = "0hgZ4sPyTiOwuZUvy422mY_EBDAzh6d5-XalB_eq2r8";
    const link = {
      linkId: "55555555-5555-4555-8555-000000000000",
      kind: "read",
      token,
      secret: `${"D".repeat(66)}==`,
      readSlot: `${"C".repeat(78)}==`,
      entryKeyMac: null,
    };
    expect(await outcomeOf(await send(rekeyClip, { ...rekeying, links: [link] }))).toBe(
      "linksChanged",
    );
    expect(world.current).toEqual(before);
  });

  it("refuses a rekey of a clip holding entries as entriesPending, storing nothing", async () => {
    world.current = clipRow({ ...IN_SLOTS, pending_entries: 1 });
    const before = world.current;
    const res = await send(rekeyClip, { ...rekeying, ...noFiles });
    expect(res.status).toBe(409);
    expect(await outcomeOf(res)).toBe("entriesPending");
    expect(world.current).toEqual(before);
  });

  it("answers only the files the rekey kept, not one removed while it was asked", async () => {
    world.current = inSlotsWithFile();
    world.beforeWrite = () => {
      if (world.current) world.current = { ...world.current, clip_files: [] };
    };
    const res = await send(rekeyClip, { ...rekeying, ...noFiles });
    expect((await res.json()).clip).toMatchObject({ version: 2, files: [] });
  });

  it("takes text without a state as a whole save does, clearing the stored one", async () => {
    world.current = clipRow({ ...IN_SLOTS, crdt_state: "b2xk", crdt_snapshot: "b2xk" });
    const { state: _state, snapshot: _snapshot, ...withoutState } = rekeying;
    expect(await outcomeOf(await send(rekeyClip, { ...withoutState, ...noFiles }))).toBe("ok");
    expect(world.current).toMatchObject({ crdt_state: null, crdt_snapshot: null });
  });

  it("stores no snapshot for a state sent without one", async () => {
    world.current = clipRow({ ...IN_SLOTS, crdt_snapshot: "b2xk" });
    const { snapshot: _snapshot, ...withoutSnapshot } = rekeying;
    expect(await outcomeOf(await send(rekeyClip, { ...withoutSnapshot, ...noFiles }))).toBe("ok");
    expect(world.current).toMatchObject({ crdt_state: "c3RhdGU=", crdt_snapshot: null });
  });

  it("turns an encrypted clip plain, its text plain", async () => {
    world.current = clipRow(IN_SLOTS);
    const plain = { ...rekeying, key: null, content: "plain" };
    const res = await send(rekeyClip, plain);
    expect((await res.json()).clip).toMatchObject({ encrypted: false, keyId: null, keySlots: [] });
    expect(world.current).toMatchObject({ content: "plain", write_proof_hash: null });
  });

  // [case, the clip, the body, the refusal]
  it.each<[string, () => WholeClip, object, string]>([
    ["over a version the clip moved past", () => clipRow({ ...IN_SLOTS, version: 2 }), {}, "stale"],
    [
      "under a key the clip no longer has",
      inSlotsWithFile,
      { expectKeyId: "b3RoZXJrZXlvdGhlcmtleW90aA==" },
      "encryption",
    ],
    ["leaving a live file's key out", inSlotsWithFile, noFiles, "filesChanged"],
    ["turning it plain with a live file", inSlotsWithFile, { key: null }, "filesBlockEncryption"],
  ])("refuses a new key %s", async (_, clip, change, code) => {
    world.current = clip();
    const found = world.current;
    expect(await outcomeOf(await send(rekeyClip, { ...rekeying, ...change }))).toBe(code);
    expect(world.current).toEqual(found);
    expect(world.announced).toEqual([]);
  });

  it("checks again a clip whose burn-after-read changed meanwhile, and rekeys it then", async () => {
    world.current = inSlotsWithFile();
    world.beforeWrite = () => {
      if (world.current) world.current = { ...world.current, burn_after_read: true };
    };
    expect(await outcomeOf(await send(rekeyClip, rekeying))).toBe("ok");
    expect(world.authorized.map((w) => w.burn)).toEqual([false, true]);
  });

  it("refuses a new key for a clip deleted meanwhile as notFound", async () => {
    world.current = clipRow(IN_SLOTS);
    world.beforeWrite = () => (world.current = null);
    expect(await outcomeOf(await send(rekeyClip, { ...rekeying, ...noFiles }))).toBe("notFound");
  });

  it("refuses text over the site's limit as tooLarge, writing nothing", async () => {
    world.current = clipRow(IN_SLOTS);
    const content = "A".repeat(sealedBase64Bytes(TEST_SITE_LIMITS.maxTextBytes) + 4);
    const res = await send(rekeyClip, { ...rekeying, ...noFiles, content });
    expect(res.status).toBe(413);
    expect(await outcomeOf(res)).toBe("tooLarge");
    expect(world.authorized).toEqual([]);
  });

  it.each([
    ["takes the largest text's ciphertext under a new key", sealedBase64Bytes, {}, "ok"],
    ["refuses as much plain text with no key", sealedBase64Bytes, { key: null }, "tooLarge"],
    ["takes the largest plain text with no key", (bytes: number) => bytes, { key: null }, "ok"],
  ])("%s", async (_case, lengthOf, change, outcome) => {
    world.current = clipRow(IN_SLOTS);
    const content = "A".repeat(lengthOf(TEST_SITE_LIMITS.maxTextBytes));
    const res = await send(rekeyClip, { ...rekeying, ...noFiles, ...change, content });
    expect(await outcomeOf(res)).toBe(outcome);
  });

  it("refuses a state over the site's cap as tooLarge, writing nothing", async () => {
    world.current = clipRow(IN_SLOTS);
    const state = "A".repeat(maxStoredCrdtStateBytes(TEST_SITE_LIMITS) + 4);
    const res = await send(rekeyClip, { ...rekeying, ...noFiles, state });
    expect(await outcomeOf(res)).toBe("tooLarge");
    expect(world.authorized).toEqual([]);
  });

  it("answers a rekey sent again with the clip as it is now, changing nothing twice", async () => {
    world.current = clipRow({ ...IN_SLOTS, version: 5 });
    world.applied.set(KEY, { clipId: clipRow().id, kind: "rekey", version: 2, answer: null });
    const res = await send(rekeyClip, rekeying);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ version: 5 });
    expect(world.authorized).toEqual([]);
  });

  it("answers a rekey sent again under the key before, its answer lost, by the key it gave", async () => {
    const rekeyed = { key_id: NEW_KEY_ID, write_proof_hash: hashSecret(NEW_PROOF) };
    world.owner = true;
    world.current = clipRow({ ...IN_SLOTS, ...rekeyed, version: 2 });
    world.applied.set(KEY, { clipId: clipRow().id, kind: "rekey", version: 2, answer: null });
    const res = await send(rekeyClip, rekeying);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ keyId: NEW_KEY_ID, version: 2 });
    expect(world.authorized).toEqual([]);
  });

  it("answers a turn to plain sent again, its answer lost, with the plain clip", async () => {
    world.owner = true;
    world.current = clipRow({ version: 2 });
    world.applied.set(KEY, { clipId: clipRow().id, kind: "rekey", version: 2, answer: null });
    const res = await send(rekeyClip, { ...rekeying, key: null });
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ encrypted: false, version: 2 });
  });

  it("answers a rekey sent again once another key replaced the one it gave, to its creator", async () => {
    world.owner = true;
    world.current = clipRow({ ...IN_SLOTS, key_id: NEW_KEY_ID, write_proof_hash: "f".repeat(64) });
    world.applied.set(KEY, { clipId: clipRow().id, kind: "rekey", version: 2, answer: null });
    const res = await send(rekeyClip, rekeying);
    expect(res.status).toBe(200);
    expect((await res.json()).clip).toMatchObject({ keyId: NEW_KEY_ID });
    expect(world.authorized).toEqual([]);
  });

  it("refuses a rekey sent again by someone no longer its creator", async () => {
    world.owner = false;
    world.current = clipRow({ ...IN_SLOTS, version: 2 });
    world.applied.set(KEY, { clipId: clipRow().id, kind: "rekey", version: 2, answer: null });
    expect(await outcomeOf(await send(rekeyClip, rekeying))).toBe("deniedChangeEncryption");
  });

  it.each([
    ["a key without its proof", { key: { ...newKey, keyProof: null } }],
    ["a key without slots", { key: { ...newKey, keySlots: [] } }],
    ["a new key under the clip's key id", { key: { ...newKey, keyId: SAVE_CASE.keyId } }],
    ["a file key of no file id", { key: { ...newKey, fileKeys: { notes: SAVE_CASE.wrappedKey } } }],
    ["no text", { content: undefined }],
  ])("refuses %s as a 400", async (_, change) => {
    world.current = clipRow(IN_SLOTS);
    expect((await send(rekeyClip, { ...rekeying, ...change })).status).toBe(400);
    expect(world.authorized).toEqual([]);
  });

  describe("on a host that holds each address to a day's budget", () => {
    // Its sealed text, state and snapshot.
    const WRITTEN = 8 + 8 + 4;
    // Over the five bytes of text the clip stored.
    const GROWTH = WRITTEN - 5;
    const holdTo = (dailyClipBytes: number) => {
      world.addressBudgets = {
        header: "x-forwarded-for",
        dailyFileBytes: 0,
        dailyClipBytes,
        dailyRewriteBytes: 1_000_000,
        dailyReadBytes: 1_000_000,
        siteDailyReadBytes: null,
      };
    };

    it("spends what the sealed text adds to the clip, from the address every unnamed one shares", async () => {
      world.current = clipRow(IN_SLOTS);
      holdTo(GROWTH);
      expect(await outcomeOf(await send(rekeyClip, { ...rekeying, ...noFiles }))).toBe("ok");
      expect([...world.spent]).toEqual([
        [spentKey("clips", UNKNOWN_ADDRESS), GROWTH],
        // All the sealed text it writes, whatever it replaces.
        [spentKey("rewrites", UNKNOWN_ADDRESS), WRITTEN],
      ]);
    });

    it("changes nothing past the budget", async () => {
      world.current = clipRow(IN_SLOTS);
      const found = world.current;
      holdTo(GROWTH - 1);
      const res = await send(rekeyClip, { ...rekeying, ...noFiles });
      expect(res.status).toBe(409);
      expect(await outcomeOf(res)).toBe("addressBudgetSpent");
      expect(world.current).toEqual(found);
      expect(world.announced).toEqual([]);
    });
  });
});
