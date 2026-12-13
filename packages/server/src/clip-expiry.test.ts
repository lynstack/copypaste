import { longestLifetime, type SiteLimits } from "@copypaste/core/limits";
import type * as DbModule from "@copypaste/db/queries";
import {
  CLIP_CREATED_AT_HEADER,
  CLIP_NAME_HEADER,
  ExpiryResponse,
  IDEMPOTENCY_KEY_HEADER,
} from "@copypaste/protocol/api";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import {
  IN_SLOTS,
  keyed,
  proofHeaders,
  TEST_ROUTE,
  clipRow,
  expectRefusal,
  fileRow,
  pendingFileRow,
  SHOWN_FILE,
} from "./test/clip-fixtures.ts";
import { resetWorld, world, writeConcurrently } from "./test/clip-route-world.ts";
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

/** The site's limits for the test at hand: `TEST_SITE_LIMITS` unless it sets others. */
let limits: SiteLimits = TEST_SITE_LIMITS;
const deps = testDeps({ siteLimits: () => limits });
const { changeClipExpiry: POST } = createApiRoutes(deps);

const NOW = Date.parse("2026-01-01T00:00:00Z");
const NOW_ISO = new Date(NOW).toISOString();
const CREATED = "2025-12-31T00:00:00.000Z";
const MIN = 60_000;
const EXPIRES = new Date(NOW + 10 * MIN).toISOString();
/** The fixture clip's own channel, where every change to it is announced. */
const CLIP_CHANNEL = { slug: "my-clip", clip: { id: clipRow().id, burn: false, encrypted: false } };

/** The clip the name holds, expiring in ten minutes. */
const shownClip = (over: Parameters<typeof clipRow>[0] = {}) =>
  clipRow({ created_at: CREATED, expires_at: EXPIRES, ...over });

/**
 * Sends a change as the page does, naming the clip it shows under `SENT_KEY` unless `headers` name
 * others.
 */
function call(body: unknown, headers: Record<string, string> = {}) {
  const req = new Request("http://x/api/clip/extend", {
    method: "POST",
    headers: {
      ...keyed({ [CLIP_NAME_HEADER]: "my-clip", [CLIP_CREATED_AT_HEADER]: CREATED }),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({}), route: TEST_ROUTE });
}

beforeEach(() => {
  limits = TEST_SITE_LIMITS;
  resetWorld();
  vi.useFakeTimers({ now: NOW });
  world.current = shownClip();
});

describe("POST /api/clip/extend", () => {
  it("lets anyone add time to a normal clip", async () => {
    const res = await call({ minutes: 15, baseExpiryVersion: 0 });
    const expected = new Date(NOW + 25 * MIN).toISOString();
    expect(res.status).toBe(200);
    // Parsed as the page parses it.
    const { clip } = v.parse(ExpiryResponse, await res.json());
    expect(clip).toMatchObject({ expiresAt: expected, isOwner: false, files: [] });
    expect(world.updates).toEqual([{ expires_at: expected, expiry_version: 1, version: 2 }]);
    expect(world.announced).toEqual([{ event: "changed", payload: {} }]);
    expect(world.announcedTo).toEqual([CLIP_CHANNEL]);
  });

  it("answers with the clip's uploaded files", async () => {
    world.current = shownClip({ clip_files: [fileRow(), pendingFileRow({ id: "x" })] });
    const { clip } = await (await call({ minutes: 15, baseExpiryVersion: 0 })).json();
    expect(clip.files).toEqual([SHOWN_FILE]);
  });

  it("moves the clip's version on, so a read from before the change is told apart", async () => {
    const res = await call({ minutes: 15, baseExpiryVersion: 0 });
    expect((await res.json()).clip.version).toBe(2);
    expect(world.current?.version).toBe(2);
  });

  it("adds time to a clip whose text another device saved mid-request", async () => {
    world.beforeWrite = () => writeConcurrently({});
    const res = await call({ minutes: 15, baseExpiryVersion: 0 });
    const expected = new Date(NOW + 25 * MIN).toISOString();
    expect((await res.json()).clip).toMatchObject({ expiresAt: expected, version: 3 });
  });

  it("answers busy when the clip keeps changing under every attempt", async () => {
    const keepWriting = () => {
      writeConcurrently({});
      world.beforeWrite = keepWriting;
    };
    world.beforeWrite = keepWriting;
    await expectRefusal(call({ minutes: 15, baseExpiryVersion: 0 }), 503, "busy");
    expect(world.current).toMatchObject({ expires_at: EXPIRES, expiry_version: 0 });
    expect(world.announced).toEqual([]);
  });

  it("refuses to extend a clip deleted and made again under the name mid-request", async () => {
    world.beforeWrite = () => writeConcurrently({ id: "made again", created_at: NOW_ISO });
    await expectRefusal(call({ minutes: 15, baseExpiryVersion: 0 }), 409, "replaced");
    expect(world.current).toMatchObject({ expires_at: EXPIRES, expiry_version: 0 });
    expect(world.announced).toEqual([]);
  });

  it("decides again who the requester is for a clip made again under the name mid-request", async () => {
    // Made again at the instant it names, so only the creator check can stop it.
    world.owner = true;
    world.beforeWrite = () => writeConcurrently({ id: "made again", owner_token_hash: "theirs" });
    const keep = call({ ttlMinutes: null, baseExpiryVersion: 0 });
    await expectRefusal(keep, 403, "deniedChangeLifetime");
    expect(world.current).toMatchObject({ expires_at: EXPIRES, expiry_version: 0 });
  });

  it.each([
    ["time added", { minutes: 15, baseExpiryVersion: 0 }],
    ["a new lifetime", { ttlMinutes: 30, baseExpiryVersion: 0 }],
  ])("refuses %s sent with no Idempotency-Key with 400, changing nothing", async (_, body) => {
    world.owner = true;
    const req = new Request("http://x/api/clip/extend", {
      method: "POST",
      headers: { [CLIP_NAME_HEADER]: "my-clip", [CLIP_CREATED_AT_HEADER]: CREATED },
      body: JSON.stringify(body),
    });
    const res = await POST(req, { params: Promise.resolve({}), route: TEST_ROUTE });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: `Send an ${IDEMPOTENCY_KEY_HEADER} header` });
    expect(world.updates).toEqual([]);
    expect(world.current).toEqual(shownClip());
  });

  it("refuses a change that names no clip, changing nothing", async () => {
    const req = new Request("http://x/api/clip/extend", {
      method: "POST",
      headers: keyed({ [CLIP_NAME_HEADER]: "my-clip" }),
      body: JSON.stringify({ minutes: 15, baseExpiryVersion: 0 }),
    });
    const res = await POST(req, {
      params: Promise.resolve({}),
      route: TEST_ROUTE,
    });
    expect(res.status).toBe(400);
    expect(world.updates).toEqual([]);
  });

  describe("a change sent again under its Idempotency-Key", () => {
    const KEY = "66666666-6666-4666-8666-666666666666";
    const once = (body: object) => call(body, { "idempotency-key": KEY });

    it("keeps the key with the change", async () => {
      await once({ minutes: 15, baseExpiryVersion: 0 });
      expect(world.updates).toHaveLength(1);
      expect(world.applied.get(KEY)).toEqual({
        clipId: clipRow().id,
        kind: "change_expiry",
        version: 2,
        answer: null,
      });
    });

    it("answers a change carried out before with the clip as it is now, adding nothing", async () => {
      world.current = shownClip({ expiry_version: 4, clip_files: [fileRow()] });
      world.applied.set(KEY, {
        clipId: clipRow().id,
        kind: "change_expiry",
        version: 2,
        answer: null,
      });
      const res = await once({ minutes: 15, baseExpiryVersion: 2 });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject({
        expiryVersion: 4,
        version: 1,
        files: [SHOWN_FILE],
      });
      expect(world.updates).toEqual([]);
      expect(world.announced).toEqual([]);
    });

    it("answers a copy from its record when its first landed mid-request", async () => {
      const later = new Date(NOW + 25 * MIN).toISOString();
      world.beforeWrite = () => {
        writeConcurrently({ expires_at: later, expiry_version: 1 });
        world.applied.set(KEY, {
          clipId: clipRow().id,
          kind: "change_expiry",
          version: 2,
          answer: null,
        });
      };
      const res = await once({ minutes: 15, baseExpiryVersion: 0 });
      expect(res.status).toBe(200);
      expect((await res.json()).clip).toMatchObject({ expiresAt: later, expiryVersion: 1 });
      expect(world.current).toMatchObject({ expires_at: later, expiry_version: 1 });
      // The one try the first copy moved the clip past, and none on the clip it left.
      expect(world.updateFilters).toEqual([{ id: clipRow().id, version: 1 }]);
    });

    // [requester, the change, the status a retry gets]
    it.each([
      ["a stranger without the key's proof", false, { minutes: 15 }, 403],
      ["a stranger proving the key", true, { minutes: 15 }, 200],
      ["a stranger proving the key, for a new lifetime", true, { ttlMinutes: 30 }, 403],
    ])(
      "answers a copy to an encrypted clip by %s as its first",
      async (_, proves, change, status) => {
        world.current = shownClip({ ...IN_SLOTS, expiry_version: 4 });
        world.applied.set(KEY, {
          clipId: clipRow().id,
          kind: "change_expiry",
          version: 2,
          answer: null,
        });
        const res = await call(
          { ...change, baseExpiryVersion: 2 },
          {
            "idempotency-key": KEY,
            ...proofHeaders(proves),
          },
        );
        expect(res.status).toBe(status);
        expect(world.updates).toEqual([]);
      },
    );

    it("refuses it on a clip made since under the name", async () => {
      world.applied.set(KEY, {
        clipId: "deleted since",
        kind: "change_expiry",
        version: 2,
        answer: null,
      });
      world.current = shownClip({ expiry_version: 4 });
      await expectRefusal(once({ minutes: 15, baseExpiryVersion: 2 }), 409, "settingChanged");
      expect(world.updates).toEqual([]);
    });
  });

  it("keeps the clip while in use when the creator asks to keep it", async () => {
    world.owner = true;
    const res = await call({ ttlMinutes: null, baseExpiryVersion: 0 });
    expect(world.updates).toEqual([
      {
        expires_at: null,
        kept_days: TEST_SITE_LIMITS.keptWhileUsedDays,
        expiry_version: 1,
        version: 2,
      },
    ]);
    expect(world.current).toMatchObject({ kept_while_used: true });
    expect((await res.json()).clip.expiresAt).toBeNull();
  });

  it.each<[string, boolean]>([
    ["one kept while in use", true],
    ["one that expires, even sooner than it does", false],
  ])("gives %s the lifetime the creator picks, from now", async (_, kept) => {
    world.owner = true;
    const later = new Date(NOW + 100 * MIN).toISOString();
    world.current = kept ? shownClip({ kept_while_used: true }) : shownClip({ expires_at: later });
    const res = await call({ ttlMinutes: 30, baseExpiryVersion: 0 });
    expect((await res.json()).clip.expiresAt).toBe(new Date(NOW + 30 * MIN).toISOString());
    expect(world.current).toMatchObject({ kept_while_used: false, expiry_version: 1 });
  });

  it.each<[string, SiteLimits["lifetimes"], number | null]>([
    ["keeping a clip in use", [30, 120], null],
    ["a lifetime", [30, 120, null], 60],
  ])("refuses %s where the site doesn't offer it", async (_, lifetimes, ttlMinutes) => {
    limits = { ...TEST_SITE_LIMITS, lifetimes, defaultLifetime: 120 };
    world.owner = true;
    await expectRefusal(call({ ttlMinutes, baseExpiryVersion: 0 }), 409, "lifetimeNotOffered");
    expect(world.updates).toEqual([]);
  });

  it("adds time up to the site's longest lifetime from now", async () => {
    const longest = longestLifetime(TEST_SITE_LIMITS);
    world.current = shownClip({ expires_at: new Date(NOW + (longest - 5) * MIN).toISOString() });
    const res = await call({ minutes: 60, baseExpiryVersion: 0 });
    expect((await res.json()).clip.expiresAt).toBe(new Date(NOW + longest * MIN).toISOString());
  });

  it("doesn't undo a change another request made after this one read the clip", async () => {
    world.owner = true;
    // The creator chose to keep it while in use.
    world.beforeWrite = () => writeConcurrently({ kept_while_used: true });
    await expectRefusal(call({ minutes: 15, baseExpiryVersion: 0 }), 409, "neverExpires");
    expect(world.current).toMatchObject({ kept_while_used: true, version: 2 });
  });

  it("adds time to the expiry another request just set", async () => {
    const later = new Date(NOW + 40 * MIN).toISOString();
    world.beforeWrite = () => writeConcurrently({ expires_at: later });
    const res = await call({ minutes: 15, baseExpiryVersion: 0 });

    expect((await res.json()).clip.expiresAt).toBe(new Date(NOW + 55 * MIN).toISOString());
  });

  it("keeps a stranger from extending a clip that turned burn-after-read mid-request", async () => {
    world.beforeWrite = () => writeConcurrently({ burn_after_read: true });
    await expectRefusal(call({ minutes: 15, baseExpiryVersion: 0 }), 403, "deniedExtend");
    expect(world.current).toMatchObject({ expires_at: EXPIRES, expiry_version: 0 });
  });

  it("reports a clip deleted mid-request as gone instead of extended", async () => {
    world.beforeWrite = () => (world.current = null);
    await expectRefusal(call({ minutes: 15, baseExpiryVersion: 0 }), 404, "notFound");
    expect(world.announced).toEqual([]);
  });

  it("validates the body before touching the clip", async () => {
    expect((await call({ minutes: 0, baseExpiryVersion: 0 })).status).toBe(400);
    expect((await call({ baseExpiryVersion: 0 })).status).toBe(400);
    // Without it, a retry while its first copy commits would add its time twice.
    expect((await call({ minutes: 15 })).status).toBe(400);
    expect(world.updates).toEqual([]);
  });
});
