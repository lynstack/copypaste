import * as v from "valibot";
import { UUID_RE } from "./clip-fields.ts";
import { DeviceKey, OwnerBadge } from "./owner-badge.ts";

/**
 * Body of `POST /api/clip/realtime`. The creator's device gets an owner badge for these
 * keys; the device key is needed so the badge can be proven, not just copied.
 */
export const RealtimeGrantRequest = v.object({
  presenceKey: v.optional(
    v.pipe(v.string("presenceKey must be a UUID"), v.regex(UUID_RE, "presenceKey must be a UUID")),
  ),
  deviceKey: v.optional(DeviceKey),
});
export type RealtimeGrantRequest = v.InferOutput<typeof RealtimeGrantRequest>;

/**
 * From `POST /api/clip/realtime`. `expiresAt` is in Unix seconds; `ownerKey` (a public
 * JWK) checks owner badges; `ownerBadge` is set only for the creator's device.
 */
export const RealtimeGrant = v.object({
  topic: v.string(),
  /** The channel only the server sends on: saves, settings, deletion. */
  eventsTopic: v.string(),
  /**
   * The clip the topics belong to, as it was when granted (they change with burn-after-read), or
   * null for the free name's.
   */
  forClip: v.nullable(v.object({ createdAt: v.string(), burnAfterRead: v.boolean() })),
  token: v.string(),
  expiresAt: v.number(),
  ownerKey: v.looseObject({ kty: v.string(), crv: v.string(), x: v.string(), y: v.string() }),
  ownerBadge: v.nullable(OwnerBadge),
  /** The server's clock (Unix ms) when it granted, so devices order joins by one clock. */
  issuedAt: v.number(),
});
export type RealtimeGrant = v.InferOutput<typeof RealtimeGrant>;
