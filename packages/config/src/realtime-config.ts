import type { LogSettings } from "@copypaste/logger/settings";
import { PublicJwk, ServerSecret } from "@copypaste/protocol/settings";
import { DEFAULT_REALTIME_PORT } from "@copypaste/protocol/wire";
import * as v from "valibot";
import { logDefaults, type LogSources, readLog } from "./log-settings.ts";
import { optional, readSettings, required } from "./read-settings.ts";
import type { Source } from "./source.ts";

/** Our realtime server's log settings when it has none, or a malformed one. */
export const DEFAULT_REALTIME_LOG_SETTINGS: LogSettings = logDefaults("copypaste-realtime-node");

const Port = v.pipe(
  v.string(),
  v.regex(/^\d{1,5}$/, "must be a port number, e.g. 27101"),
  v.transform(Number),
  v.maxValue(65_535, "must be a port number, e.g. 27101"),
);

/** Where each setting of our realtime server comes from. */
export type RealtimeSources = {
  /** The port it listens on; unset, `DEFAULT_REALTIME_PORT`. */
  port: Source;
  /** The public half of the app's signing key, which verifies the tokens it grants. */
  publicKey: Source;
  /** The Bearer token the app's server posts announcements with. */
  serverSecret: Source;
  log: LogSources;
};

/** Our realtime server's config: each of its settings read when asked, checked by its rule. */
export type RealtimeConfig = {
  port: () => number;
  publicJwk: () => PublicJwk;
  serverSecret: () => string;
  log: () => LogSettings;
};

/** The settings `sources` give our realtime server. */
export function defineRealtimeConfig(sources: RealtimeSources): RealtimeConfig {
  return {
    port: () => readSettings({ port: optional(sources.port, Port) }).port ?? DEFAULT_REALTIME_PORT,
    publicJwk: () => readSettings({ key: required(sources.publicKey, PublicJwk) }).key,
    serverSecret: () =>
      readSettings({ secret: required(sources.serverSecret, ServerSecret) }).secret,
    log: () => readLog(sources.log, DEFAULT_REALTIME_LOG_SETTINGS.serviceName),
  };
}
