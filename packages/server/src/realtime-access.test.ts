import { CLIP_NAME_HEADER } from "@copypaste/protocol/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ActiveClipModule from "./active-clip.ts";
import { createApiRoutes } from "./api-routes.ts";
import type * as OwnerTokenModule from "./owner-token.ts";
import { clipRow, TEST_ROUTE } from "./test/clip-fixtures.ts";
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
    world.current = clipRow({ id: "second", created_at: "2026-01-02T00:00:00.000Z" });
    const second = await (await call()).json();
    const grants = [free, first, firstBurning, second];
    const topics = grants.flatMap((g) => [g.topic, g.eventsTopic]);
    // A token granted on the free name, on a clip deleted since, or on a normal clip whose
    // creator then turned burn-after-read on, admits none of the later channels.
    expect(new Set(topics).size).toBe(topics.length);
    expect(grants.map((g) => g.forClip)).toEqual([
      null,
      { createdAt: "2026-01-01T00:00:00.000Z", burnAfterRead: false },
      { createdAt: "2026-01-01T00:00:00.000Z", burnAfterRead: true },
      { createdAt: "2026-01-02T00:00:00.000Z", burnAfterRead: false },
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
