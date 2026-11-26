import {
  DEFAULT_REALTIME_DRIVER,
  RealtimeDriver,
  type RealtimeDriverName,
} from "@copypaste/protocol/realtime-drivers";
import {
  RealtimeInternalUrl,
  RealtimeUrl,
  ServerSecret,
  SigningJwk,
  TopicSecret,
} from "@copypaste/protocol/settings";
import { realtimeHttpOrigin } from "@copypaste/protocol/wire";
import type * as v from "valibot";
import { noSettings, optional, readSettings, required } from "./read-settings.ts";
import { UNSET, type Source } from "./source.ts";
import type { SupabaseProject } from "./supabase-settings.ts";

/** What an error names the realtime driver setting by when the config file sets it. */
export const REALTIME_DRIVER_KEY = "liveSync.driver";

/** Where live sync's settings come from. */
export type LiveSyncSources = {
  /** Read at build: the browser's transport goes with it. */
  driver: Source;
  signingKey: Source;
  topicSecret: Source;
  /**
   * Our realtime server: its origin as browsers reach it (at build), its secret, and its origin
   * as the app's server reaches it, when not the browsers' one (a private network's).
   */
  copypaste?: { url: Source; serverSecret: Source; internalUrl?: Source };
};

/** The realtime server the app's server announces through, by its driver. */
export type RealtimeSettings =
  | { driver: "supabase"; url: string; secretKey: string }
  | { driver: "copypaste"; httpOrigin: string; serverSecret: string };

/** Live sync's settings, each read when asked. */
export type LiveSyncConfig = {
  /** Whether live sync is asked for: its signing key or its topic secret set. */
  requested: () => boolean;
  signingJwk: () => v.InferOutput<typeof SigningJwk>;
  topicSecret: () => string;
  realtime: () => RealtimeSettings;
};

/** The sources the build writes in: the driver and our realtime server's public origin. */
export type LiveSyncAtBuild = { driver: Source; copypasteUrl: Source };

/**
 * Live sync's settings from `sources`, those read at build from `atBuild`, the Supabase driver's
 * from `supabase`.
 */
export function liveSyncSettings(
  sources: LiveSyncSources,
  atBuild: LiveSyncAtBuild,
  supabase: () => SupabaseProject,
): LiveSyncConfig {
  const realtimeDriver = (): RealtimeDriverName =>
    readSettings({ [REALTIME_DRIVER_KEY]: optional(atBuild.driver, RealtimeDriver) })[
      REALTIME_DRIVER_KEY
    ] ?? DEFAULT_REALTIME_DRIVER;

  const realtimeOf: {
    [N in RealtimeDriverName]: () => Extract<RealtimeSettings, { driver: N }>;
  } = {
    supabase: () => ({ driver: "supabase", ...supabase() }),
    copypaste: () => {
      const server = sources.copypaste ?? noSettings("copypaste");
      const { url, serverSecret, internalUrl } = readSettings({
        url: required(atBuild.copypasteUrl, RealtimeUrl),
        serverSecret: required(server.serverSecret, ServerSecret),
        internalUrl: optional(server.internalUrl ?? UNSET, RealtimeInternalUrl),
      });
      const httpOrigin = internalUrl ?? realtimeHttpOrigin(url);
      return { driver: "copypaste", httpOrigin, serverSecret };
    },
  };

  return {
    requested: () =>
      [sources.signingKey, sources.topicSecret].some((source) => Boolean(source.read().value)),
    signingJwk: () => readSettings({ key: required(sources.signingKey, SigningJwk) }).key,
    topicSecret: () => readSettings({ secret: required(sources.topicSecret, TopicSecret) }).secret,
    realtime: () => realtimeOf[realtimeDriver()](),
  };
}
