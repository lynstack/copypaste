import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { DeviceKey, OwnerBadge, ownerBadgeMessage, ownerProofMessage } from "./owner-badge.ts";

const KEY = { x: "a".repeat(43), y: "b".repeat(43) };

describe("DeviceKey", () => {
  it("takes a P-256 public key's coordinates", () => {
    expect(v.parse(DeviceKey, KEY)).toStrictEqual(KEY);
  });

  it.each([
    ["a short coordinate", { ...KEY, x: "a".repeat(42) }],
    ["a long coordinate", { ...KEY, x: "a".repeat(44) }],
    ["a coordinate after other text", { ...KEY, x: `.${"a".repeat(43)}` }],
    ["a coordinate not base64url", { ...KEY, y: `${"b".repeat(42)}+` }],
    ["no y", { x: KEY.x }],
    ["no object", "key"],
  ])("refuses %s, naming what it must be", (_, key) => {
    expect(v.safeParse(DeviceKey, key).issues?.[0]?.message).toBe(
      "deviceKey must be a P-256 public key ({ x, y })",
    );
  });
});

describe("the texts signed", () => {
  it("label each kind, so no signature passes for another", () => {
    expect(ownerBadgeMessage("t", "p", KEY, 9)).toBe(
      `copypaste-owner-badge\nt\np\n${KEY.x}.${KEY.y}\n9`,
    );
    expect(ownerProofMessage("t", "p", "ref", "n")).toBe("copypaste-owner-proof\nt\np\nref\nn");
  });
});

it("checks an owner badge for its expiry and signature", () => {
  expect(v.safeParse(OwnerBadge, { exp: 1, sig: "s" }).success).toBe(true);
  expect(v.safeParse(OwnerBadge, { exp: 1 }).success).toBe(false);
  expect(v.safeParse(OwnerBadge, { sig: "s" }).success).toBe(false);
});
