import { createHash } from "node:crypto";
import type { SiteLimits } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import { isOwnerToken, randomOwnerToken } from "@copypaste/protocol/api";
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

  const SALT = "AAAAAAAAAAAAAAAAAAAAAA==";
  it.each([
    [
      "a plain clip",
      {},
      {
        encrypted: false,
        salt: null,
        key_kind: null,
        kdf_iterations: null,
        burn_after_read: false,
      },
    ],
    ["a burn-after-read clip", { burnAfterRead: true }, { burn_after_read: true }],
    [
      "an encrypted clip",
      {
        encrypted: true,
        salt: SALT,
        keyKind: "passphrase",
        kdfIterations: 600_000,
        keyCheck: SAVE_CASE.keyCheck,
      },
      {
        encrypted: true,
        salt: SALT,
        key_kind: "passphrase",
        kdf_iterations: 600_000,
        burn_after_read: false,
      },
    ],
    [
      "a clip under a link's key",
      { encrypted: true, salt: SALT, keyKind: "link", keyCheck: SAVE_CASE.keyCheck },
      { encrypted: true, salt: SALT, key_kind: "link", kdf_iterations: null },
    ],
  ])("creates %s with the settings sent", async (_case, settings, stored) => {
    world.current = null;
    await putClip({ content: "hi", createOnly: true, ...settings });
    expect(world.current).toMatchObject(stored);
  });

  it("makes a plain clip with no key's kind nor count", async () => {
    world.current = null;
    await putClip({ content: "hi", createOnly: true });
    expect(world.inserts).toEqual([
      expect.objectContaining({ encrypted: false, key_kind: null, kdf_iterations: null }),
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
});

describe("PUT /api/clip by a create that finds the clip already made", () => {
  const create = (body: Record<string, unknown>) =>
    putClip({ content: "mine", encrypted: false, salt: null, burnAfterRead: false, ...body });
  const SALT_A = "AAAAAAAAAAAAAAAAAAAAAA==";
  const SALT_B = "BBBBBBBBBBBBBBBBBBBBBB==";

  beforeEach(() => {
    world.owner = true; // e.g. its creator's other tab, holding the same owner token
  });

  it("never writes plain words over an encrypted clip", async () => {
    world.current = clipRow({ encrypted: true, salt: SALT_A });
    const res = await create({});
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toEqual([]);
  });

  it("never writes words encrypted with another key", async () => {
    world.current = clipRow({ encrypted: true, salt: SALT_A });
    expect(
      (
        await create({
          encrypted: true,
          salt: SALT_B,
          keyKind: "passphrase",
          kdfIterations: 600_000,
          keyCheck: SAVE_CASE.keyCheck,
        })
      ).status,
    ).toBe(409);
    expect(world.updates).toEqual([]);
  });

  it("checks the key again when the clip changed while saving", async () => {
    world.current = clipRow({ encrypted: true, salt: SALT_A, version: 4 });
    world.beforeWrite = () => writeConcurrently({ salt: SALT_B }); // the passphrase changed
    const res = await create({
      encrypted: true,
      salt: SALT_A,
      keyKind: "passphrase",
      kdfIterations: 600_000,
      keyCheck: SAVE_CASE.keyCheck,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "encryption" });
    expect(world.updates).toHaveLength(1);
  });

  it("replaces only the text, keeping the clip's settings", async () => {
    world.current = clipRow({ burn_after_read: true });
    expect((await create({})).status).toBe(200);
    expect(world.updates[0]).toMatchObject({ content: "mine", encrypted: false });
    expect(world.updates[0]).not.toHaveProperty("burn_after_read");
  });
});
