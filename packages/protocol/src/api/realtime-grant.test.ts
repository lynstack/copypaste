import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { RealtimeGrant, RealtimeGrantRequest } from "./realtime-grant.ts";

const KEY = { x: "a".repeat(43), y: "b".repeat(43) };
const PRESENCE = "11111111-1111-4111-8111-111111111111";

it.each([
  [{}, null],
  [{ presenceKey: PRESENCE, deviceKey: KEY }, null],
  [{ presenceKey: "me" }, "presenceKey must be a UUID"],
  [{ presenceKey: 7 }, "presenceKey must be a UUID"],
])("a grant request %j: %s", (body, problem) => {
  expect(v.safeParse(RealtimeGrantRequest, body).issues?.[0]?.message ?? null).toBe(problem);
});

describe("a grant as the server answers it", () => {
  const GRANT = {
    topic: "t",
    eventsTopic: "e",
    forClip: {
      createdAt: "2026-01-01T00:00:00.000Z",
      burnAfterRead: false,
      keyId: null,
      channel: "0123456789abcdef",
    },
    token: "jwt",
    expiresAt: 1,
    ownerKey: { kty: "EC", crv: "P-256", ...KEY },
    ownerBadge: null,
    issuedAt: 2,
  };

  it("is taken whole", () => {
    expect(v.parse(RealtimeGrant, GRANT)).toStrictEqual(GRANT);
  });

  it.each([
    ["the clip's createdAt", { forClip: { ...GRANT.forClip, createdAt: undefined } }],
    ["whether the clip burns", { forClip: { ...GRANT.forClip, burnAfterRead: undefined } }],
    ["the clip's key id", { forClip: { ...GRANT.forClip, keyId: undefined } }],
    ["the channel it names", { forClip: { ...GRANT.forClip, channel: undefined } }],
    ["the owner key's curve", { ownerKey: { kty: "EC", ...KEY } }],
    ["the owner key's y", { ownerKey: { kty: "EC", crv: "P-256", x: KEY.x } }],
  ])("is refused without %s", (_, change) => {
    expect(v.safeParse(RealtimeGrant, { ...GRANT, ...change }).success).toBe(false);
  });
});
