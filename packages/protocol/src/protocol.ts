import * as v from "valibot";

// The `copypaste` wire protocol, between the browser's transport (`@copypaste/client`) and
// CopyPaste's realtime server (`apps/realtime-node`): one JSON message per websocket frame.

/**
 * The devices on a channel, by presence key: each key's tracked payloads, one per connection
 * that tracked under it, each with `presence_ref`, the server's id for that tracking, new each
 * time a connection tracks again.
 */
export type PresenceState = Record<string, unknown[]>;

/**
 * What changed in a channel's presence: the payloads tracked since (`joins`) and those gone
 * (`leaves`: a connection that left, or tracked again under a new `presence_ref`), by key.
 */
export type PresenceDiff = { joins: PresenceState; leaves: PresenceState };

const presenceRef = (meta: unknown): unknown =>
  typeof meta === "object" && meta !== null && "presence_ref" in meta ? meta.presence_ref : null;

/** `metas` but those whose `presence_ref` is one of `gone`'s; one with none is never matched. */
const without = (metas: unknown[], gone: unknown[]) => {
  const refs = new Set(gone.map(presenceRef));
  return metas.filter((meta) => {
    const ref = presenceRef(meta);
    return ref === null || !refs.has(ref);
  });
};

/**
 * `state` with `diff` applied, as Phoenix Presence syncs a diff: each payload in `leaves` dropped
 * by its `presence_ref`, each in `joins` added last (one it holds already moved there); a key
 * left with none goes. `state` is unchanged.
 */
export function applyPresenceDiff(state: PresenceState, { joins, leaves }: PresenceDiff) {
  const next: PresenceState = { ...state };
  for (const [key, metas] of Object.entries(joins)) {
    next[key] = [...without(next[key] ?? [], metas), ...metas];
  }
  for (const [key, metas] of Object.entries(leaves)) {
    const kept = without(next[key] ?? [], metas);
    if (kept.length > 0) next[key] = kept;
    else delete next[key];
  }
  return next;
}

/** The largest frame either side takes, as Supabase Free caps a Realtime message. */
export const MAX_FRAME_BYTES = 256 * 1024;

/**
 * What one connection may send: a token bucket of frames and one of their bytes (UTF-8), each
 * full (`burst`) as the connection opens and filled again at `perSecond`. A server closes a
 * connection whose frame finds either without room for it (`CLOSE_CODES.rateExceeded`). A page
 * sends a few frames a second, and of text at most `BROADCAST_MAX_BYTES` (`@copypaste/core`)
 * twice a second, which fits.
 */
export const FRAME_BUDGET = {
  frames: { burst: 100, perSecond: 20 },
  bytes: { burst: 4 * MAX_FRAME_BYTES, perSecond: 2 * MAX_FRAME_BYTES },
} as const;

/**
 * The largest presence a connection may track: its payload's bytes as JSON (UTF-8). A server
 * refuses a larger one (`tracked`, `ok: false`), as every member is sent each one.
 */
export const MAX_PRESENCE_BYTES = 2 * 1024;

/** How often the browser sends a heartbeat, and asks for the token again, as realtime-js does. */
export const HEARTBEAT_MS = 25_000;

/** How long a server keeps a connection open that has sent no valid token. */
export const AUTH_WAIT_MS = 10_000;

/** The port our realtime server listens on when none is set. */
export const DEFAULT_REALTIME_PORT = 27101;

/** The connections our realtime server holds at once when no other number is set. */
export const DEFAULT_REALTIME_MAX_CONNECTIONS = 2000;

/** The connections our realtime server lets on one channel when no other number is set. */
export const DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS = 200;

/** The path the app's server posts its announcements to, with `REALTIME_SERVER_SECRET`. */
export const BROADCAST_PATH = "/broadcast";
/** The path that returns 200 while the realtime server runs. */
export const HEALTH_PATH = "/health";

/**
 * Where our realtime server at the ws(s) origin `wsOrigin` takes HTTP (`BROADCAST_PATH`,
 * `HEALTH_PATH`) when a host names no other: the same origin, over http(s).
 */
export const realtimeHttpOrigin = (wsOrigin: string): string => wsOrigin.replace(/^ws/, "http");

/**
 * The close code for each limit of the server's that ended a connection, or refused a new one just
 * after it opened, as a browser is told nothing of a refused upgrade. Each names what a person is
 * told:
 * - `addressFull`: the connection's address holds as many connections as one may;
 * - `addressSpent`: its address spent its day of live sync (`liveSyncDayEnds`);
 * - `siteSpent`: every address together spent the server's.
 */
const LIMIT_CLOSES = { addressFull: 4004, addressSpent: 4005, siteSpent: 4006 } as const;

/** A limit of the realtime server's that a page can meet (`LIMIT_CLOSES`). */
export type LiveSyncLimit = keyof typeof LIMIT_CLOSES;

/**
 * Close codes the realtime server ends a connection with, for good: the browser connects again
 * only with a new grant (`use-recovery-while-not-live`). Any other close it reconnects after.
 */
export const CLOSE_CODES = {
  /** The token was missing, invalid or expired. */
  tokenRefused: 4001,
  /** A frame that isn't a message of this protocol: a binary one, whatever it holds, included. */
  badMessage: 4002,
  /** The connection sent more frames, or more bytes, than `FRAME_BUDGET` allows. */
  rateExceeded: 4003,
  ...LIMIT_CLOSES,
} as const;

/** The limit a connection closed with `code` met; null for any other close. */
export function liveSyncLimitOf(code: number): LiveSyncLimit | null {
  const limits = Object.keys(LIMIT_CLOSES) as LiveSyncLimit[];
  return limits.find((limit) => LIMIT_CLOSES[limit] === code) ?? null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When (ms) the UTC day of `now` ends: what was spent of a day of live sync is given back then. */
export const liveSyncDayEnds = (now: number): number => (Math.floor(now / DAY_MS) + 1) * DAY_MS;

// What a server owes the order of what it sends, which clients and the conformance suite rely on:
// - it handles one connection's frames one at a time, in order, each one's fan-out sent before
//   the next is handled, so the reply to a heartbeat follows all a connection sent before it;
// - an announcement (`BROADCAST_PATH`) reaches each member after what was sent it before.

const Topic = v.pipe(v.string(), v.nonEmpty(), v.maxLength(200));
const Payload = v.record(v.string(), v.unknown());
const Ref = v.pipe(v.number(), v.integer());
const PresenceStateSchema = v.record(v.string(), v.array(v.unknown()));

/** A frame the browser sends: one JSON message per websocket frame. */
export const ClientFrame = v.variant("type", [
  /** First on each connection, and again with each new token. */
  v.object({ type: v.literal("auth"), token: v.string() }),
  /** With `presenceKey`, this connection can appear in the channel's presence under it. */
  v.object({ type: v.literal("join"), topic: Topic, presenceKey: v.optional(Topic) }),
  v.object({ type: v.literal("leave"), topic: Topic }),
  /** Publishes this connection's presence; the server replies `tracked` with the same `ref`. */
  v.object({ type: v.literal("track"), topic: Topic, ref: Ref, payload: Payload }),
  /** To the others on a joined channel, never back to this connection. */
  v.object({ type: v.literal("broadcast"), topic: Topic, event: Topic, payload: Payload }),
  /** Answered by a heartbeat with the same `ref`. */
  v.object({ type: v.literal("heartbeat"), ref: Ref }),
]);
export type ClientFrame = v.InferOutput<typeof ClientFrame>;

/** A frame the realtime server sends: one JSON message per websocket frame. */
export const ServerFrame = v.variant("type", [
  v.object({ type: v.literal("joined"), topic: Topic }),
  /** The channel is refused or left by the server, for good on this connection. */
  v.object({ type: v.literal("ended"), topic: Topic }),
  v.object({ type: v.literal("tracked"), ref: Ref, ok: v.boolean() }),
  v.object({ type: v.literal("broadcast"), topic: Topic, event: Topic, payload: Payload }),
  /** The channel's whole presence state, sent to a connection as it joins. */
  v.object({ type: v.literal("presence"), topic: Topic, state: PresenceStateSchema }),
  /** What changed in the presence since, sent to every member on each change. */
  v.object({
    type: v.literal("presence-diff"),
    topic: Topic,
    joins: PresenceStateSchema,
    leaves: PresenceStateSchema,
  }),
  v.object({ type: v.literal("heartbeat"), ref: Ref }),
]);
export type ServerFrame = v.InferOutput<typeof ServerFrame>;

/** What the app's server posts to `BROADCAST_PATH`: a message for every device on `topic`. */
export const ServerBroadcast = v.object({ topic: Topic, event: Topic, payload: Payload });
export type ServerBroadcast = v.InferOutput<typeof ServerBroadcast>;

/** `raw` parsed as JSON and checked against `schema`; null for anything else. */
export function parseFrame<T>(schema: v.GenericSchema<unknown, T>, raw: string): T | null {
  try {
    const result = v.safeParse(schema, JSON.parse(raw));
    return result.success ? result.output : null;
  } catch {
    return null;
  }
}
