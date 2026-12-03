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
  /**
   * The clip's channel, where its devices type and list themselves; null for a device granted the
   * events channel alone: one proving no key of an encrypted clip, which may hear that it
   * changed, ended or was re-keyed, never its devices' typing.
   */
  topic: v.nullable(v.string()),
  /**
   * The channel only the server sends on: saves, settings, deletion. Beside a null `topic`, the
   * clip's notice channel, which carries none of its text and the same whether it burns
   * (`noticeOf`).
   */
  eventsTopic: v.string(),
  /**
   * The clip the topics belong to, as it was when granted (its channel and events change with
   * burn-after-read and with its key, `keyId` null while unencrypted; its notices don't), or null
   * for the free name's. `burnAfterRead` is null beside a null `topic`: one proving none of an
   * encrypted clip's key is told nothing of burning. `channel` names the channel and events
   * granted (`ClipMeta.channel`), which its read links move too; null beside a null `topic`, as
   * no link moves its notices.
   */
  forClip: v.nullable(
    v.object({
      createdAt: v.string(),
      burnAfterRead: v.nullable(v.boolean()),
      keyId: v.nullable(v.string()),
      channel: v.nullable(v.string()),
    }),
  ),
  token: v.string(),
  expiresAt: v.number(),
  ownerKey: v.looseObject({ kty: v.string(), crv: v.string(), x: v.string(), y: v.string() }),
  ownerBadge: v.nullable(OwnerBadge),
  /** The server's clock (Unix ms) when it granted, so devices order joins by one clock. */
  issuedAt: v.number(),
});
export type RealtimeGrant = v.InferOutput<typeof RealtimeGrant>;
