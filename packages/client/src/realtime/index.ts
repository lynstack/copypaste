// What a live-sync client and its transports use, in a browser or in Node. A server reads
// `live-sync-settings` alone, a subpath of its own, so it loads none of this.
export { channelsAgainst, type ChannelsOf } from "./channel-move.ts";
export {
  checkConnectionWhenShown,
  type CheckedSocket,
  SHOWN_CHECK_MS,
} from "./connection-check.ts";
export { grantRunsLow, TOKEN_REFRESH_MARGIN_SECONDS } from "./grant-timing.ts";
export { LiveSyncLimitError } from "./realtime-transport.ts";
export type {
  ConnectTransport,
  JoinStatus,
  PresenceState,
  RealtimeTransport,
  TransportChannel,
  TransportConnection,
  TransportOf,
} from "./realtime-transport.ts";
export {
  longestReconnectWait,
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  reconnectDelay,
} from "./reconnect.ts";
