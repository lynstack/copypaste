// Client only: the clip's live-sync channel, with presence and devices, over a transport.
export {
  connectClipChannel,
  hostRunsLiveSync,
  preloadRealtime,
  realtimeToPreconnect,
  isNotLive,
  type ChannelStatus,
  type NotLiveStatus,
  type ClipChannel,
} from "./realtime";
export { reportFailedJoin } from "./failed-join";
export { NoLiveSyncError } from "./realtime-clients";
export type { ChannelDevice } from "./device-tracker";
export { watchAsReader, type ReaderWatch, type WatchStatus } from "./watch-as-reader";
export { LiveSyncSetupError } from "@copypaste/client/live-sync-settings";
/**
 * The clip messages devices send each other, beside the device tracker's own events (owner
 * proofs, typing); every other clip message only the server sends.
 * @public The fake channels read it from the real module, which knip can't follow.
 */
export { PEER_EVENTS } from "#/shared/api";
