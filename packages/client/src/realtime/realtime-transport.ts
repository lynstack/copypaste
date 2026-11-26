/**
 * Where a channel's join stands: "joined", or "ended". An error or a time-out ends it until the
 * transport joins it again on its own; a close the server made ends it for good, and the page
 * connects anew (`use-recovery-while-not-live`). The logic treats both the same.
 */
export type JoinStatus = "joined" | "ended";

/**
 * The devices on a channel, by presence key (several entries a key when connections share it,
 * which `readPresence` marks shared). A transport of another server makes the same.
 */
export type { PresenceState } from "@copypaste/protocol/wire";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import type { RealtimeDriverName } from "@copypaste/protocol/realtime-drivers";
import type { PresenceState } from "@copypaste/protocol/wire";

/** One private channel, joined with the connection's token. */
export type TransportChannel = {
  /**
   * Hears `event` broadcast by others on the channel, never this device's own; returns the
   * handler's result, so a test can await it.
   */
  onBroadcast: (event: string, hear: (payload: unknown) => unknown) => void;
  /** Hears each new presence state; returns the handler's result, so a test can await it. */
  onPresenceSync: (hear: (state: PresenceState) => unknown) => void;
  /** Joins the channel, reporting each change of `JoinStatus`. */
  join: (onStatus: (status: JoinStatus) => void) => void;
  /**
   * Publishes this device's presence; false when the channel isn't joined, or the server refused
   * it or didn't answer.
   */
  track: (payload: Record<string, unknown>) => Promise<boolean>;
  /** Broadcasts to the others on the channel; only once it is joined. */
  send: (event: string, payload: Record<string, unknown>) => void;
};

/** A connection to the realtime server, its channels sharing it. */
export type TransportConnection = {
  /** A channel of `topic`; with `presenceKey`, this device appears in its presence under it. */
  channel: (topic: string, options?: { presenceKey: string }) => TransportChannel;
  /** Leaves every channel and closes the connection. */
  close: () => void;
};

/**
 * Connects, asking `token` for the grant's token, and resolves once channels may be joined with
 * it. While connected, it asks `token` again at least every minute (realtime-js: each 25 s
 * heartbeat), which is when a grant is refreshed, and hands the server any new token it gives.
 */
export type ConnectTransport = (token: () => Promise<string>) => Promise<TransportConnection>;

/**
 * A way to reach a realtime server: the live-sync channels' only tie to it. `Settings`: where it
 * is, which the app gives it (from what it was built with).
 */
export type RealtimeTransport<Settings> = {
  /** Starts loading what connecting needs, e.g. while the clip itself loads; never throws. */
  preload: () => void;
  /** How to connect to the server `settings` name. */
  configure: (settings: Settings) => ConnectTransport;
};

/** The transport of the realtime server `D`, configured with its live-sync settings whole. */
export type TransportOf<D extends RealtimeDriverName> = RealtimeTransport<
  Extract<LiveSyncSettings, { driver: D }>
>;
