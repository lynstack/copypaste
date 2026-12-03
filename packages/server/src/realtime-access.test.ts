import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { defined } from "@copypaste/vitest-config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import { channelMark, clipTopics } from "./live-sync/channel-topics.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, IN_SLOTS, proofHeaders, TEST_ROUTE } from "./test/clip-fixtures.ts";
import { resetWorld, world } from "./test/clip-route-world.ts";
import { testDeps, testLiveSync } from "./test/test-deps.ts";

vi.mock("./active-clip.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof ActiveClipModule>()),
  ...(await import("./test/clip-route-world.ts")).activeClipDoubles,
}));
vi.mock("./owner-token.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof OwnerTokenModule>()),
  ...(await import("./test/clip-route-world.ts")).ownerTokenDoubles,
}));

const deps = testDeps();
const { grantRealtimeAccess } = createApiRoutes(deps);

const PRESENCE_KEY = "0b6f3c2a-8f1e-4d2b-9c3a-1e2f3a4b5c6d";
const DEVICE_KEY = { x: "a".repeat(43), y: "b".repeat(43) };

function call(body?: unknown, headers: Record<string, string> = {}) {
  const naming = { [CLIP_NAME_HEADER]: "my-clip", ...headers };
  const req = new Request("http://x/api/clip/realtime", {
    method: "POST",
    ...(body === undefined
      ? { headers: naming }
      : {
          body: typeof body === "string" ? body : JSON.stringify(body),
          headers: { "content-type": "application/json", ...naming },
        }),
  });
  return grantRealtimeAccess(req, {
    params: Promise.resolve({}),
    route: TEST_ROUTE,
  });
}

/** The claims of a token granted. */
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());

beforeEach(() => {
  resetWorld();
  const liveSync = testLiveSync();
  deps.liveSync = () => liveSync;
});

describe("POST /api/clip/realtime on an encrypted clip", () => {
  // [requester, its owner token, its key's proof, whether the clip burns, what it may hear]
  it.each([
    ["a stranger", false, false, false, "events alone"],
    ["a stranger", false, false, true, "events alone"],
    ["a stranger with the key", false, true, false, "its channel and events"],
    ["the creator", true, false, false, "events alone"],
    ["the creator", true, false, true, "events alone"],
    ["the creator with the key", true, true, false, "its channel and events"],
    ["the creator with the key", true, true, true, "its channel and events"],
  ])("grants %s (burning: %s, %s) %s", async (_, owner, proves, burns, hears) => {
    world.current = clipRow({ ...IN_SLOTS, burn_after_read: burns });
    world.owner = owner;
    const res = await call(
      { presenceKey: PRESENCE_KEY, deviceKey: DEVICE_KEY },
      proofHeaders(proves),
    );
    expect(res.status).toBe(200);
    const grant = (await res.json()) as {
      topic: string | null;
      eventsTopic: string;
      forClip: { createdAt: string; burnAfterRead: boolean | null; channel: string | null };
      token: string;
      ownerBadge: object | null;
    };
    const claims = claimsOf(grant.token);
    const joins = hears === "its channel and events";
    expect([grant.topic !== null, claims.clip_topic !== undefined]).toEqual([joins, joins]);
    expect(claims.clip_events_topic).toBe(grant.eventsTopic);
    // Whether it burns, told only with the key: the events alone tell nothing of it.
    expect(grant.forClip.burnAfterRead).toBe(joins ? burns : null);
    // Which channel it joins, told with the channel alone: no link moves the notices.
    expect(grant.forClip.channel).toBe(joins ? channelMark(defined(world.current)) : null);
    // A badge for its presence on the clip's channel, which it joins only with the key.
    expect(grant.ownerBadge !== null).toBe(owner && joins);
  });

  it("grants one proving none of an encrypted clip's key its notice channel, burning or not", async () => {
    const eventsFor = async (burns: boolean) => {
      world.current = clipRow({ ...IN_SLOTS, burn_after_read: burns });
      const grant = (await (await call()).json()) as { eventsTopic: string; token: string };
      expect(claimsOf(grant.token).clip_events_topic).toBe(grant.eventsTopic);
      return grant.eventsTopic;
    };
    const row = clipRow(IN_SLOTS);
    const subject = { slug: "my-clip", clip: { ...row, encrypted: true } };
    const { noticeTopic } = clipTopics(subject, testLiveSync().topicSecret());
    expect(await eventsFor(false)).toBe(noticeTopic);
    expect(await eventsFor(true)).toBe(noticeTopic);
  });

  it("never admits a device granted while the clip was plain, or under its key, after a new key", async () => {
    const grantOn = async (row: Parameters<typeof clipRow>[0]) => {
      world.current = clipRow(row);
      return (await (await call(undefined, proofHeaders(true))).json()) as {
        topic: string;
        eventsTopic: string;
        forClip: { keyId: string | null };
      };
    };
    const NEW_KEY_ID = "BBBBBBBBBBBBBBBBBBBBBB==";
    const grants = [
      await grantOn({}),
      await grantOn(IN_SLOTS),
      await grantOn({ ...IN_SLOTS, key_id: NEW_KEY_ID }),
    ];
    const topics = grants.flatMap((g) => [g.topic, g.eventsTopic]);
    expect(new Set(topics).size).toBe(topics.length);
    expect(grants.map((g) => g.forClip.keyId)).toEqual([null, IN_SLOTS.key_id, NEW_KEY_ID]);
  });

  it("refuses a stranger proving the key the channels of an encrypted burn-after-read clip", async () => {
    world.current = clipRow({ ...IN_SLOTS, burn_after_read: true });
    const res = await call(undefined, proofHeaders(true));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("deniedLiveSync");
  });
});

describe("POST /api/clip/realtime", () => {
  it("signs the token at the second the grant was issued", async () => {
    const issuedAt = Date.parse("2026-06-01T00:00:00.400Z");
    vi.useFakeTimers({ now: issuedAt });
    const body = await (await call()).json();
    expect(body.issuedAt).toBe(issuedAt);
    expect(claimsOf(body.token).iat).toBe(Math.floor(issuedAt / 1000));
  });

  it("takes a body that isn't JSON as no body", async () => {
    const res = await call(undefined, { "content-type": "text/plain" });
    expect(res.status).toBe(200);
    expect((await res.json()).ownerBadge).toBeNull();
  });

  it("gives a free name no owner badge, though the request comes as a creator", async () => {
    world.current = null;
    world.owner = true;
    const res = await call({ presenceKey: PRESENCE_KEY, deviceKey: DEVICE_KEY });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ forClip: null, ownerBadge: null });
  });

  it("grants a token for the clip's own channel to anyone with the link", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.topic).toMatch(/^clip-[0-9a-f]{40}$/);
    const claims = claimsOf(body.token);
    expect(claims.clip_topic).toBe(body.topic);
    expect(body.eventsTopic).toMatch(/^clip-events-[0-9a-f]{40}$/);
    expect(claims.clip_events_topic).toBe(body.eventsTopic);
    expect(body.expiresAt).toBe(claims.exp);
  });

  it("gives the creator's device an owner badge for its presence key, and nobody else", async () => {
    const asStranger = await (
      await call({ presenceKey: PRESENCE_KEY, deviceKey: DEVICE_KEY })
    ).json();
    expect(asStranger.ownerBadge).toBeNull();
    expect(asStranger.ownerKey).toMatchObject({ kty: "EC", crv: "P-256" });
    expect(asStranger.ownerKey).not.toHaveProperty("d");

    world.owner = true;
    const asOwner = await (await call({ presenceKey: PRESENCE_KEY, deviceKey: DEVICE_KEY })).json();
    expect(asOwner.ownerBadge).toEqual({ exp: asOwner.expiresAt, sig: expect.any(String) });
    expect(asOwner.issuedAt).toEqual(expect.any(Number));
    // A badge without a device key to prove it with could be copied.
    expect((await (await call({ presenceKey: PRESENCE_KEY })).json()).ownerBadge).toBeNull();
    expect((await (await call()).json()).ownerBadge).toBeNull();
  });

  it("expires the owner badge with the token, though a second passes while signing", async () => {
    world.owner = true;
    let clock = 1_800_000_000_000;
    const now = vi.spyOn(Date, "now").mockImplementation(() => (clock += 600));
    try {
      const res = await (await call({ presenceKey: PRESENCE_KEY, deviceKey: DEVICE_KEY })).json();
      expect(res.ownerBadge.exp).toBe(res.expiresAt);
    } finally {
      now.mockRestore();
    }
  });

  it("refuses a malformed presence or device key", async () => {
    expect((await call({ presenceKey: "not-a-uuid" })).status).toBe(400);
    expect((await call({ presenceKey: PRESENCE_KEY, deviceKey: { x: "short" } })).status).toBe(400);
  });

  it("grants a token for a name with no clip yet, so a waiting tab sees it once created", async () => {
    world.current = null;
    expect((await call()).status).toBe(200);
  });

  it("grants each clip under a name, burning or not, and the free name, channels of their own", async () => {
    world.current = null;
    const free = await (await call()).json();
    world.current = clipRow({ id: "first", created_at: "2026-01-01T00:00:00.000Z" });
    const first = await (await call()).json();
    world.owner = true;
    world.current = clipRow({
      id: "first",
      created_at: "2026-01-01T00:00:00.000Z",
      burn_after_read: true,
    });
    const firstBurning = await (await call()).json();
    const readLink = {
      link_id: "66666666-6666-4666-8666-000000000001",
      kind: "read" as const,
      secret: "AbC_-9xyzXYZ0123456789",
      key_id: null,
    };
    const firstShared = clipRow({
      id: "first",
      created_at: "2026-01-01T00:00:00.000Z",
      clip_links: [readLink],
    });
    world.current = firstShared;
    const firstWithLink = await (await call()).json();
    world.current = clipRow({ id: "second", created_at: "2026-01-02T00:00:00.000Z" });
    const second = await (await call()).json();
    const grants = [free, first, firstBurning, firstWithLink, second];
    const topics = grants.flatMap((g) => [g.topic, g.eventsTopic]);
    // A token granted on the free name, on a clip deleted since, on a normal clip whose creator
    // then turned burn-after-read on, or on one whose read link was then turned off, admits none
    // of the later channels.
    expect(new Set(topics).size).toBe(topics.length);
    const markOf = (row: Parameters<typeof clipRow>[0]) => channelMark(clipRow(row));
    expect(grants.map((g) => g.forClip)).toEqual([
      null,
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        burnAfterRead: false,
        keyId: null,
        channel: markOf({ id: "first" }),
      },
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        burnAfterRead: true,
        keyId: null,
        channel: markOf({ id: "first", burn_after_read: true }),
      },
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        burnAfterRead: false,
        keyId: null,
        channel: channelMark(firstShared),
      },
      {
        createdAt: "2026-01-02T00:00:00.000Z",
        burnAfterRead: false,
        keyId: null,
        channel: markOf({ id: "second" }),
      },
    ]);
  });

  it("answers 503, not a server error, when live sync isn't set up", async () => {
    deps.liveSync = () => null;
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Live sync is not set up on this server",
      code: "liveSyncUnavailable",
    });
  });

  it("refuses strangers on burn-after-read clips, so they can't read without burning", async () => {
    world.current = clipRow({ burn_after_read: true });
    expect((await call()).status).toBe(403);
    world.owner = true;
    expect((await call()).status).toBe(200);
  });
});
