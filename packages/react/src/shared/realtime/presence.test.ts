import { generateKeyPairSync, sign } from "node:crypto";
import { MAX_PRESENCE_BYTES } from "@copypaste/protocol/wire";
import { describe, expect, it } from "vitest";
import { ownerBadgeMessage } from "#/shared/api";
import { importPublicKey } from "./device-key";
import { readPresence } from "./presence";

const server = generateKeyPairSync("ec", { namedCurve: "P-256" });
const now = 1_800_000_000_000;
const exp = now / 1000 + 3600;
const deviceKey = { x: "x".repeat(43), y: "y".repeat(43) };
const otherKey = { x: "a".repeat(43), y: "b".repeat(43) };
const notAKey = { x: "a", y: "b" };

function badge(topic: string, key: string, expires = exp, device = deviceKey) {
  const sig = sign("sha256", Buffer.from(ownerBadgeMessage(topic, key, device, expires)), {
    key: server.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return { exp: expires, sig: sig.toString("base64url") };
}

const info = (extra: Record<string, unknown> = {}) => ({
  joinedAt: now - 60_000,
  device: "Chrome on macOS",
  deviceKey,
  ownerBadge: null,
  ...extra,
});

async function read(state: Record<string, unknown[]>) {
  const serverKey = await importPublicKey(server.publicKey.export({ format: "jwk" }));
  return readPresence(state, "clip-abc", serverKey, now);
}

const claims = (entries: Awaited<ReturnType<typeof read>>) =>
  entries.filter((e) => e.ownerClaim).map((e) => e.key);

describe("what a device publishes", () => {
  it("fits the largest presence a realtime server takes, with the longest name and a badge", () => {
    // Four bytes a character: the most a name of the length the others show can weigh.
    const device = "𝒳".repeat(60);
    const largest = info({ device, ownerBadge: badge("clip-abc", "a") });
    const bytes = new TextEncoder().encode(JSON.stringify(largest)).length;
    expect(bytes).toBeLessThanOrEqual(MAX_PRESENCE_BYTES);
  });
});

describe("readPresence", () => {
  it("lists each device with what it published", async () => {
    expect(await read({ a: [{ ...info(), presence_ref: "r1" }] })).toEqual([
      {
        key: "a",
        ref: "r1",
        shared: false,
        device: "Chrome on macOS",
        joinedAt: now - 60_000,
        ownerClaim: null,
      },
    ]);
  });

  it("claims owner only for a badge signed for this channel, key, device key and time", async () => {
    const entries = await read({
      owner: [info({ ownerBadge: badge("clip-abc", "owner") })],
      copied: [info({ ownerBadge: badge("clip-abc", "owner") })],
      otherClip: [info({ ownerBadge: badge("clip-other", "otherClip") })],
      expired: [info({ ownerBadge: badge("clip-abc", "expired", now / 1000 - 1) })],
      otherDevice: [info({ ownerBadge: badge("clip-abc", "otherDevice"), deviceKey: otherKey })],
      forged: [info({ ownerBadge: { exp, sig: "AAAA" } })],
      // Signed over, but no P-256 key: the server's grant would never have named it.
      notAKey: [
        info({ ownerBadge: badge("clip-abc", "notAKey", exp, notAKey), deviceKey: notAKey }),
      ],
    });
    expect(claims(entries)).toEqual(["owner"]);
    expect(entries.find((e) => e.key === "owner")?.ownerClaim).toEqual(deviceKey);
  });

  it("claims no owner for a key held by two connections", async () => {
    const owner = info({ ownerBadge: badge("clip-abc", "owner") });
    expect(claims(await read({ owner: [owner, { ...owner, device: "Evil phone" }] }))).toEqual([]);
  });

  it("leaves out payloads that don't parse, and caps and defaults the device name", async () => {
    const entries = await read({
      junk: ["nope"],
      noTime: [{ device: "x" }],
      long: [info({ device: "x".repeat(200) })],
      none: [info({ device: 5 })],
    });
    expect(entries.map((e) => [e.key, e.device.length])).toEqual([
      ["long", 60],
      ["none", 0],
    ]);
  });
});
