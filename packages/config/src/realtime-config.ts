import { LoggableError } from "@copypaste/logger/exception";
import type { LogSettings } from "@copypaste/logger/settings";
import { PublicJwk, ServerSecret } from "@copypaste/protocol/settings";
import {
  DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
  DEFAULT_REALTIME_MAX_CONNECTIONS,
  DEFAULT_REALTIME_PORT,
} from "@copypaste/protocol/wire";
import * as v from "valibot";
import { logDefaults, type LogSources, readLog } from "./log-settings.ts";
import { HeaderName, nameOf, optional, readSettings, required, WholeMb } from "./read-settings.ts";
import type { Source } from "./source.ts";

/** Our realtime server's log settings when it has none, or a malformed one. */
export const DEFAULT_REALTIME_LOG_SETTINGS: LogSettings = logDefaults("copypaste-realtime-node");

const Port = v.pipe(
  v.string(),
  v.regex(/^\d{1,5}$/, "must be a port number, e.g. 27101"),
  v.transform(Number),
  v.maxValue(65_535, "must be a port number, e.g. 27101"),
);

/** How many connections: a whole number, 1 or more. */
const Count = v.pipe(
  v.string(),
  v.regex(/^[1-9]\d{0,8}$/, "must be a whole number, 1 or more"),
  v.transform(Number),
);

/** Where each setting of our realtime server comes from. */
export type RealtimeSources = {
  /** The port it listens on; unset, `DEFAULT_REALTIME_PORT`. */
  port: Source;
  /** The public half of the app's signing key, which verifies the tokens it grants. */
  publicKey: Source;
  /** The Bearer token the app's server posts announcements with. */
  serverSecret: Source;
  /** The connections it holds at once; unset, `DEFAULT_REALTIME_MAX_CONNECTIONS`. */
  maxConnections: Source;
  /** The connections it lets on one channel; unset, `DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS`. */
  maxChannelMembers: Source;
  /** The request header its reverse proxy writes each client's address in; unset, it reads none. */
  clientAddressHeader: Source;
  /** The connections one client address may hold at once; unset, no limit. */
  addressMaxConnections: Source;
  /** What it may send in a UTC day on one address's account, in MB (1,000,000 bytes); as above. */
  addressDailyMb: Source;
  /** What it may send in a UTC day in all, in MB; as above. */
  dailyMb: Source;
  log: LogSources;
};

/** What our realtime server holds each client address, and all of them, to; null: no such limit. */
type RealtimeUsageLimits = {
  addressHeader: string | null;
  limits: {
    addressConnections: number | null;
    addressDailyBytes: number | null;
    dailyBytes: number | null;
  };
};

/** Our realtime server's config: each of its settings read when asked, checked by its rule. */
export type RealtimeConfig = {
  port: () => number;
  publicJwk: () => PublicJwk;
  serverSecret: () => string;
  maxConnections: () => number;
  maxChannelMembers: () => number;
  usageLimits: () => RealtimeUsageLimits;
  log: () => LogSettings;
};

/**
 * What an address and the server may hold and send. Throws a `LoggableError` for a limit on an
 * address without the header that names it, which would hold every visitor together to it, and for
 * an address's day that reaches the server's: one visitor would end everyone's live sync.
 */
function readUsageLimits(sources: RealtimeSources): RealtimeUsageLimits {
  const { header, ...limits } = readSettings({
    header: optional(sources.clientAddressHeader, HeaderName),
    addressConnections: optional(sources.addressMaxConnections, Count),
    addressDailyBytes: optional(sources.addressDailyMb, WholeMb),
    dailyBytes: optional(sources.dailyMb, WholeMb),
  });
  const addressDaily = nameOf(sources.addressDailyMb, "addressDailyMb");
  if (header === null) {
    const name = nameOf(sources.clientAddressHeader, "clientAddressHeader");
    if (limits.addressConnections !== null) {
      const connections = nameOf(sources.addressMaxConnections, "addressMaxConnections");
      throw new LoggableError(`${connections} needs ${name}: connections are counted by address`);
    }
    if (limits.addressDailyBytes !== null) {
      throw new LoggableError(`${addressDaily} needs ${name}: what is sent is counted by address`);
    }
  }
  const { addressDailyBytes, dailyBytes } = limits;
  if (addressDailyBytes !== null && dailyBytes !== null && addressDailyBytes >= dailyBytes) {
    throw new LoggableError(`${addressDaily} must be below ${nameOf(sources.dailyMb, "dailyMb")}`);
  }
  return { addressHeader: header, limits };
}

/** The settings `sources` give our realtime server. */
export function defineRealtimeConfig(sources: RealtimeSources): RealtimeConfig {
  return {
    port: () => readSettings({ port: optional(sources.port, Port) }).port ?? DEFAULT_REALTIME_PORT,
    publicJwk: () => readSettings({ key: required(sources.publicKey, PublicJwk) }).key,
    serverSecret: () =>
      readSettings({ secret: required(sources.serverSecret, ServerSecret) }).secret,
    maxConnections: () =>
      readSettings({ max: optional(sources.maxConnections, Count) }).max ??
      DEFAULT_REALTIME_MAX_CONNECTIONS,
    maxChannelMembers: () =>
      readSettings({ max: optional(sources.maxChannelMembers, Count) }).max ??
      DEFAULT_REALTIME_MAX_CHANNEL_MEMBERS,
    usageLimits: () => readUsageLimits(sources),
    log: () => readLog(sources.log, DEFAULT_REALTIME_LOG_SETTINGS.serviceName),
  };
}
