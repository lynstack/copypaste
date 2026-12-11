import { createHash } from "node:crypto";
import { CLIP_ROW_BYTES, DATABASE_FULL_SHARE, type SiteLimits } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { IDEMPOTENCY_KEY_HEADER, isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
import { LINK_SLOT, PASSPHRASE_SLOT, SAVE_CASE, TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  callRoute,
  clipRow,
  expectRefusal,
  IN_SLOTS,
  proofHeaders,
  SLOT_ROWS,
  TO_CLIP_ROW,
} from "./test/clip-fixtures.ts";
import { resetWorld, spentKey, world, writeConcurrently } from "./test/clip-route-world.ts";
import { putClip } from "./test/clip-saves.ts";
import { TEST_DATABASE_SIZE_LIMIT_BYTES, testDeps } from "./test/test-deps.ts";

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

const SAVE_ID = "33333333-3333-4333-8333-333333333333";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

beforeEach(resetWorld);

describe("PUT /api/clip creating a clip", () => {
  it("creates a clip and hands its creator an owner token", async () => {
    world.current = null;
    const res = await putClip({ content: "hi", createOnly: true });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.created).toBe(true);
    expect(isOwnerToken(body.ownerToken)).toBe(true);
    expect(world.inserts[0]).toMatchObject({ owner_token_hash: sha256(body.ownerToken) });
    expect(world.current).toMatchObject({ content: "hi", version: 1 });
    expect(body.clip).toMatchObject({
      content: "hi",
      updates: [],
      version: 1,
      isOwner: true,
      files: [],
    });
  });

  it("keeps a clip asked to never expire while in use, shown without an expiry", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00.000Z") });
    world.current = null;
    const res = await putClip({ createOnly: true, ttlMinutes: null });
    expect(world.inserts[0]).toMatchObject({ expires_at: null });
    const window = new Date(Date.now() + TEST_SITE_LIMITS.keptWhileUsedDays * 24 * 60 * 60 * 1000);
    expect(world.current).toMatchObject({
      kept_while_used: true,
      expires_at: window.toISOString(),
    });
    expect((await res.json()).clip.expiresAt).toBeNull();
  });

  const MIN = 60_000;
  const NOW = Date.parse("2026-01-01T00:00:00.000Z");
  const after = (minutes: number) => new Date(NOW + minutes * MIN).toISOString();
  const NO_KEEPING = { ...TEST_SITE_LIMITS, lifetimes: [30, 120], defaultLifetime: 120 };
  it.each<[string, { ttlMinutes?: number | null }, SiteLimits, string | null]>([
    ["the site's default, asked for none", {}, TEST_SITE_LIMITS, after(120)],
    ["a lifetime the site offers", { ttlMinutes: 30 }, TEST_SITE_LIMITS, after(30)],
    ["keeping it in use, which the site offers", { ttlMinutes: null }, TEST_SITE_LIMITS, null],
  ])("creates a clip for %s", async (_, ttl, limits, expiresAt) => {
    vi.useFakeTimers({ now: NOW });
    world.current = null;
    expect((await putClip({ createOnly: true, ...ttl }, { limits })).status).toBe(201);
    expect(world.inserts[0]).toMatchObject({ expires_at: expiresAt });
  });

  it.each<[string, { ttlMinutes?: number | null }, SiteLimits]>([
    ["a lifetime the site doesn't offer", { ttlMinutes: 15 }, TEST_SITE_LIMITS],
    ["keeping it in use, which the site doesn't offer", { ttlMinutes: null }, NO_KEEPING],
  ])("refuses a clip asked for %s", async (_, ttl, limits) => {
    world.current = null;
    await expectRefusal(
      putClip({ createOnly: true, ...ttl }, { limits }),
      409,
      "lifetimeNotOffered",
    );
    expect(world.inserts).toEqual([]);
  });

  it("creates a clip sent with no text as an empty one", async () => {
    world.current = null;
    expect((await putClip({ createOnly: true })).status).toBe(201);
    expect(world.current).toMatchObject({ content: "" });
  });

  const KEY_ID = "AAAAAAAAAAAAAAAAAAAAAA==";
  it.each([
    [
      "a plain clip",
      {},
      { encrypted: false, key_id: null, write_proof_hash: null, burn_after_read: false },
    ],
    ["a burn-after-read clip", { burnAfterRead: true }, { burn_after_read: true }],
    [
      "an encrypted clip",
      {
        encrypted: true,
        keyId: KEY_ID,
        keySlots: [PASSPHRASE_SLOT],
        keyProof: SAVE_CASE.keyProof,
        entryKey: SAVE_CASE.entryKey,
      },
      {
        encrypted: true,
        key_id: KEY_ID,
        write_proof_hash: sha256(SAVE_CASE.keyProof),
        burn_after_read: false,
      },
    ],
  ])("creates %s with the settings sent", async (_case, settings, stored) => {
    world.current = null;
    await putClip({ content: "hi", createOnly: true, ...settings });
    expect(world.current).toMatchObject(stored);
  });

  it("creates an encrypted clip: its slots, and its key's proof by its hash alone", async () => {
    world.current = null;
    const res = await putClip({
      content: "sealed",
      createOnly: true,
      encrypted: true,
      keyId: SAVE_CASE.keyId,
      keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
      keyProof: SAVE_CASE.keyProof,
      entryKey: SAVE_CASE.entryKey,
    });
    expect(res.status).toBe(201);
    expect(world.inserts).toEqual([
      expect.objectContaining({
        encrypted: true,
        key_id: SAVE_CASE.keyId,
        write_proof_hash: sha256(SAVE_CASE.keyProof),
        key_slots: SLOT_ROWS.map(({ key_id: _key, created_at: _at, seq: _seq, ...slot }) => slot),
        entry_key: {
          public_key: SAVE_CASE.entryKey.publicKey,
          private_key: SAVE_CASE.entryKey.wrappedPrivateKey,
        },
      }),
    ]);
    const answer = await res.text();
    expect(JSON.parse(answer)).toMatchObject({
      created: true,
      clip: {
        encrypted: true,
        keyId: SAVE_CASE.keyId,
        keySlots: [PASSPHRASE_SLOT, LINK_SLOT],
        pendingEntries: 0,
      },
    });
    // The private key is the database's alone, wrapped: no response carries it.
    expect(answer).not.toContain("wrappedPrivateKey");
    expect(answer).not.toContain(SAVE_CASE.keyProof);
    expect(answer).not.toContain(sha256(SAVE_CASE.keyProof));
  });

  it.each([
    ["a plain clip", {}, 409, "encryption"],
    // It proves no key of that clip, which it may change with none.
    ["a clip under another key", IN_SLOTS, 403, "keyRequired"],
  ] as const)(
    "refuses the create of an encrypted clip that finds the name taken by %s, writing nothing",
    async (_, taken, status, code) => {
      world.current = clipRow(taken);
      const keyId = "bmV3a2V5bmV3a2V5bmV3aw==";
      const res = putClip({
        content: "sealed",
        encrypted: true,
        keyId,
        keySlots: [PASSPHRASE_SLOT],
        keyProof: SAVE_CASE.keyProof,
        entryKey: SAVE_CASE.entryKey,
      });
      await expectRefusal(res, status, code);
      expect([world.inserts, world.updates]).toEqual([[], []]);
    },
  );

  it("answers the create of an encrypted clip sent again with the clip's slots", async () => {
    const key = "44444444-4444-4444-8444-444444444444";
    world.current = clipRow(IN_SLOTS);
    world.owner = true;
    world.applied.set(key, { clipId: world.current.id, kind: "create", version: 1, answer: null });
    const res = await putClip(
      {
        content: "sealed",
        createOnly: true,
        encrypted: true,
        keyId: SAVE_CASE.keyId,
        keySlots: [PASSPHRASE_SLOT],
        keyProof: SAVE_CASE.keyProof,
        entryKey: SAVE_CASE.entryKey,
      },
      { headers: { [IDEMPOTENCY_KEY_HEADER]: key } },
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      created: true,
      clip: { keySlots: [PASSPHRASE_SLOT, LINK_SLOT] },
    });
    expect(world.inserts).toEqual([]);
  });

  it("makes a plain clip with no key, slots nor write proof", async () => {
    world.current = null;
    await putClip({ content: "hi", createOnly: true });
    expect(world.inserts).toEqual([
      expect.objectContaining({
        encrypted: false,
        key_id: null,
        write_proof_hash: null,
        key_slots: null,
      }),
    ]);
  });

  it("saves only the text when another request made the clip first", async () => {
    world.current = null;
    world.owner = true;
    // Made between the route's read and its insert.
    world.beforeWrite = () => (world.current = clipRow({ burn_after_read: true }));
    const res = await putClip({ content: "mine", burnAfterRead: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ created: false, clip: { version: 2 } });
    expect(world.inserts).toHaveLength(1);
    expect(world.current).toMatchObject({ content: "mine", burn_after_read: true, version: 2 });
    expect(world.announced).toEqual([
      {
        event: "saved",
        payload: { version: 2, createdAt: clipRow().created_at, encrypted: false },
      },
    ]);
  });

  it("creates a clip with the snapshot of its state, and the save that made it", async () => {
    world.current = null;
    await putClip({ content: "hi", state: "c3RhdGU=", snapshot: "c25hcA==", saveId: SAVE_ID });
    expect(world.inserts[0]).toMatchObject({ crdt_snapshot: "c25hcA==", last_save_id: SAVE_ID });
  });

  it("makes the token the creator sent its owner token, so a retry after a lost answer still owns it", async () => {
    world.current = null;
    const token = randomOwnerToken();
    const res = await putClip({ content: "hi" }, { ownerToken: token });
    expect(res.status).toBe(201);
    expect((await res.json()).ownerToken).toBe(token);
    expect(world.inserts[0]).toMatchObject({ owner_token_hash: sha256(token) });
  });

  it("refuses to create with an owner token not of the form it makes", async () => {
    world.current = null;
    const res = await putClip({ content: "hi" }, { ownerToken: "short" });
    expect(res.status).toBe(400);
    expect(world.inserts).toHaveLength(0);
  });

  it("won't create when the editor expects the clip to exist", async () => {
    world.current = null;
    await expectRefusal(putClip({ content: "x", ...TO_CLIP_ROW }), 404, "notFound");
  });

  describe("in a database near its size limit", () => {
    const FULL_AT = Math.floor(TEST_DATABASE_SIZE_LIMIT_BYTES * DATABASE_FULL_SHARE);

    it("makes no clip once the database holds its share of the limit", async () => {
      world.current = null;
      world.databaseBytes = FULL_AT;
      await expectRefusal(putClip({ content: "hi", createOnly: true }), 409, "siteFull");
      expect(world.current).toBeNull();
      expect(world.announced).toEqual([]);
    });

    it("makes one a byte below it", async () => {
      world.current = null;
      world.databaseBytes = FULL_AT - 1;
      expect((await putClip({ content: "hi", createOnly: true })).status).toBe(201);
    });

    it("counts its share of a limit in whole bytes, as the database takes it", async () => {
      world.current = null;
      const { saveClip } = await import("./clip-save.ts");
      // Nine tenths of 11 bytes is 9.9: full at 9.
      world.databaseBytes = 9;
      const deps = testDeps({ databaseSizeLimitBytes: () => 11 });
      const body = { content: "hi", createOnly: true };
      const res = await callRoute(saveClip(deps), { slug: "my-clip" }, { method: "PUT", body });
      await expectRefusal(Promise.resolve(res), 409, "siteFull");
    });

    it("makes one at any size on a site that sets no limit", async () => {
      world.current = null;
      world.databaseBytes = Number.MAX_SAFE_INTEGER;
      const { saveClip } = await import("./clip-save.ts");
      const deps = testDeps({ databaseSizeLimitBytes: () => null });
      const body = { content: "hi", createOnly: true };
      const res = await callRoute(saveClip(deps), { slug: "my-clip" }, { method: "PUT", body });
      expect(res.status).toBe(201);
    });

    it("still saves a clip that exists", async () => {
      world.databaseBytes = TEST_DATABASE_SIZE_LIMIT_BYTES;
      const res = await putClip({ content: "more", baseVersion: 1, ...TO_CLIP_ROW });
      expect(res.status).toBe(200);
    });
  });

  describe("on a host that holds each address to a day's budget", () => {
    const from = { "x-forwarded-for": "198.51.100.1, 203.0.113.7" };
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

    it("spends a new clip's text and row from the address its proxy wrote", async () => {
      world.current = null;
      holdTo(CLIP_ROW_BYTES + 2);
      const res = await putClip({ content: "hi", createOnly: true }, { headers: from });
      expect(res.status).toBe(201);
      expect([...world.spent]).toEqual([[spentKey("clips", "203.0.113.7"), CLIP_ROW_BYTES + 2]]);
    });

    it("makes no clip past the budget, telling no one", async () => {
      world.current = null;
      holdTo(CLIP_ROW_BYTES + 1);
      const refusal = putClip({ content: "hi", createOnly: true }, { headers: from });
      await expectRefusal(refusal, 409, "addressBudgetSpent");
      expect(world.current).toBeNull();
      expect(world.announced).toEqual([]);
    });

    it("refuses text that makes a clip larger past it, and takes text that doesn't", async () => {
      holdTo(0);
      const longer = { content: "hello!", baseVersion: 1, ...TO_CLIP_ROW };
      await expectRefusal(putClip(longer, { headers: from }), 409, "addressBudgetSpent");
      expect(world.current).toMatchObject({ content: "hello", version: 1 });
      const same = { content: "HELLO", baseVersion: 1, ...TO_CLIP_ROW };
      expect((await putClip(same, { headers: from })).status).toBe(200);
    });

    it("refuses an appended update past it, storing nothing", async () => {
      holdTo(3);
      const append = { update: "dXBk", baseVersion: 1, expectKeyId: null, ...TO_CLIP_ROW };
      await expectRefusal(putClip(append, { headers: from }), 409, "addressBudgetSpent");
      expect(world.current).toMatchObject({ version: 1 });
      expect(world.announced).toEqual([]);
    });
  });
});

describe("PUT /api/clip by a create that finds the clip already made", () => {
  // Sent proving the key of the clip there, which a save of its text needs.
  const create = (body: Record<string, unknown>) =>
    putClip(
      { content: "mine", encrypted: false, keyId: null, burnAfterRead: false, ...body },
      { headers: proofHeaders(true) },
    );
  const KEY_ID_A = "AAAAAAAAAAAAAAAAAAAAAA==";
  const KEY_ID_B = "BBBBBBBBBBBBBBBBBBBBBB==";
  /** A create of an encrypted clip under `keyId`. */
  const encryptedUnder = (keyId: string) => ({
    encrypted: true,
    keyId,
    keySlots: [PASSPHRASE_SLOT],
    keyProof: SAVE_CASE.keyProof,
    entryKey: SAVE_CASE.entryKey,
  });

  beforeEach(() => {
    world.owner = true; // e.g. its creator's other tab, holding the same owner token
  });

  it("never writes plain words over an encrypted clip", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID_A });
    const res = await create({});
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toEqual([]);
  });

  it("never writes words encrypted with another key", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID_A });
    const res = await create(encryptedUnder(KEY_ID_B));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toEqual([]);
  });

  it("checks the key again when the clip changed while saving", async () => {
    world.current = clipRow({ ...IN_SLOTS, key_id: KEY_ID_A, version: 4 });
    world.beforeWrite = () => writeConcurrently({ key_id: KEY_ID_B }); // the passphrase changed
    const res = await create(encryptedUnder(KEY_ID_A));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toHaveLength(1);
  });

  it("replaces only the text, keeping the clip's settings", async () => {
    world.current = clipRow({ burn_after_read: true });
    expect((await create({})).status).toBe(200);
    expect(world.updates[0]).toMatchObject({ content: "mine" });
    expect(world.updates[0]).not.toHaveProperty("burn_after_read");
    expect(world.updates[0]).not.toHaveProperty("encrypted");
  });
});
