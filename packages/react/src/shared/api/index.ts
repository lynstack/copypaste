export { api, siteLimits } from "./clip-api";
export { SITE_LIMITS_RETRY_MS, type SiteLimitsRecord } from "./site-limits";
export { useSiteLimits } from "./use-site-limits";
export { ApiError } from "@copypaste/client/api";
export {
  Outbox,
  RESEND_BASE_MS,
  RESEND_MAX_MS,
  sendUntilAnswered,
  type IdempotencyKey,
  type Resending,
} from "@copypaste/client/outbox";
export {
  APP_VERSION_PATH,
  fetchAppVersion,
  noteServerMayBeNewer,
  onServerMayBeNewer,
} from "./app-version";
export type { HolderLink } from "@copypaste/client/api";
export {
  type AddClipLinkRequest,
  type ClipLink,
  type LinkedClip,
  type LinkRealtimeGrant,
  CatchUp,
  ClipAppendResponse,
  ClipFile,
  ClipGetResponse,
  type ClipMessage,
  ClipMeta,
  ClipPayload,
  type ClipRef,
  type AddKeySlotRequest,
  type RekeyClipRequest,
  type ClipEntriesResponse,
  type ClipEntry,
  type ClipInbox,
  type SendEntryRequest,
  type TakenEntries,
  EntryKey,
  ClipSaveResponse,
  type ClipLocked,
  type ClipSealed,
  DeviceKey,
  KeySlot,
  type HeldClip,
  MovedClip,
  OwnerBadge,
  ownerBadgeMessage,
  ownerProofMessage,
  parseClipMessage,
  PEER_EVENTS,
  RealtimeGrant,
  type SaveClipBody,
  SaveClipRequest,
  SERVER_EVENTS,
  type ServerClipMessage,
} from "@copypaste/protocol/api";
export { prefetchClip, primeClip, takeClip } from "./clip-prefetch";
export { OPAQUE_MIME } from "@copypaste/core/files";
export { OUT_OF_ROOM, REFUSALS, type RefusalCode } from "@copypaste/core/refusals";
