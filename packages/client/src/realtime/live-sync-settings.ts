// Which realtime server a host's settings name, what a client needs to reach it and where it
// connects: read by the page, the CSP and `GET /api/live-sync` alike, with no transport loaded.
import { isBareOrigin, isRealtimeOrigin } from "@copypaste/core/origin";
import { LoggableError } from "@copypaste/logger/exception";
import type { LiveSyncSettings } from "@copypaste/protocol/api";
import {
  NO_LIVE_SYNC,
  RealtimeChoice,
  type RealtimeDriverName,
} from "@copypaste/protocol/realtime-drivers";
import { StunUrls } from "@copypaste/protocol/settings";
import * as v from "valibot";

/** How a host names its live sync to its page, as its settings say it; each may be unset. */
export type HostLiveSync = {
  /** What carries its live sync (`REALTIME_CHOICES`); unset, it runs without (`NO_LIVE_SYNC`). */
  realtimeDriver?: string | undefined;
  /** Supabase's project URL and publishable key, for its Realtime. */
  supabaseUrl?: string | undefined;
  supabasePublishableKey?: string | undefined;
  /** CopyPaste's own realtime server's (`apps/realtime-node`) `ws://` or `wss://` origin. */
  realtimeUrl?: string | undefined;
  /** The STUN servers a direct transfer asks, as set (`StunUrls`); unset, none. */
  stunUrls?: string | undefined;
};

/**
 * A host's live sync set up wrong: a realtime server it names with no driver, without its
 * settings or with a URL of the wrong form, or none it installs. Joining again can't help,
 * unlike a connection that fails. Its message names what is wrong, never a value, and is logged.
 * A host that runs without live sync (`NO_LIVE_SYNC`) is set up right, and throws none.
 */
export class LiveSyncSetupError extends LoggableError {
  override name = "LiveSyncSetupError";
}

/**
 * The realtime server `host` names; null for a host that runs without live sync: one that says
 * so (`NO_LIVE_SYNC`), or names nothing. Throws `LiveSyncSetupError` for any other name.
 */
export function realtimeDriverOf(host: HostLiveSync): RealtimeDriverName | null {
  const parsed = v.safeParse(RealtimeChoice, host.realtimeDriver || NO_LIVE_SYNC);
  if (!parsed.success) {
    throw new LiveSyncSetupError(`The realtime driver ${parsed.issues[0].message}`);
  }
  return parsed.output === NO_LIVE_SYNC ? null : parsed.output;
}

/**
 * `url`, a Supabase project's, if it is an http(s) URL on a bare origin (`isBareOrigin`), which
 * the CSP can name; throws `LiveSyncSetupError` for anything else.
 */
export function checkedSupabaseUrl(url: string): string {
  if (URL.canParse(url) && isBareOrigin(new URL(url).origin)) return url;
  throw new LiveSyncSetupError("The Supabase URL must be an http:// or https:// URL");
}

/**
 * `url`, CopyPaste's own realtime server's, if it is a bare ws:// or wss:// origin; throws
 * `LiveSyncSetupError` naming what is wrong, for it unset too.
 */
export function checkedRealtimeUrl(url: string | undefined): string {
  if (!url) throw new LiveSyncSetupError("Missing the realtime server's URL");
  if (isRealtimeOrigin(url)) return url;
  throw new LiveSyncSetupError("The realtime server's URL must be a ws:// or wss:// origin");
}

/** What a client needs of `host`'s settings to reach each realtime server. */
const SETTINGS_FROM: { [D in RealtimeDriverName]: (host: HostLiveSync) => LiveSyncSettings } = {
  supabase: ({ supabaseUrl: url, supabasePublishableKey: publishableKey }) => {
    if (!url || !publishableKey)
      throw new LiveSyncSetupError("Missing the Supabase URL or publishable key");
    return { driver: "supabase", url: checkedSupabaseUrl(url), publishableKey };
  },
  copypaste: ({ realtimeUrl }) => ({ driver: "copypaste", url: checkedRealtimeUrl(realtimeUrl) }),
};

/**
 * How a client reaches the live sync `host` sets up; null for a host that runs without it
 * (`NO_LIVE_SYNC`). Throws `LiveSyncSetupError`, naming what is missing or wrong.
 */
export function liveSyncSettings(host: HostLiveSync): LiveSyncSettings | null {
  const driver = realtimeDriverOf(host);
  return driver && SETTINGS_FROM[driver](host);
}

/** Supabase Realtime's websocket URL, of the project at `url` (`checkedSupabaseUrl`). */
export const supabaseRealtimeSocketUrl = (url: string): string =>
  `${url.replace(/^http/, "ws")}/realtime/v1`;

/** The origins a browser's live sync connects to on each realtime server, from `host`'s URL. */
const CONNECT_ORIGINS: { [D in RealtimeDriverName]: (host: HostLiveSync) => string[] } = {
  // realtime-js: a websocket on the project's origin, and HTTP for a message sent before a join.
  supabase: ({ supabaseUrl }) => {
    if (!supabaseUrl) return [];
    const { origin } = new URL(checkedSupabaseUrl(supabaseUrl));
    return [origin, new URL(supabaseRealtimeSocketUrl(origin)).origin];
  },
  copypaste: ({ realtimeUrl }) => [checkedRealtimeUrl(realtimeUrl)],
};

/**
 * The bare origins the browser's live sync connects to, which the CSP allows: none for a host
 * that runs without live sync, nor for an unset Supabase project URL on the `supabase` driver,
 * which a page reports where it connects. Throws `LiveSyncSetupError` for a URL of the wrong
 * form, or a driver with none.
 */
export function connectOrigins(host: HostLiveSync): string[] {
  const driver = realtimeDriverOf(host);
  return driver ? CONNECT_ORIGINS[driver](host) : [];
}

/** The http(s) origin of each realtime server's websocket, from `host`'s URL. */
const PRECONNECT_ORIGIN: { [D in RealtimeDriverName]: (host: HostLiveSync) => string | null } = {
  supabase: ({ supabaseUrl }) =>
    supabaseUrl ? new URL(checkedSupabaseUrl(supabaseUrl)).origin : null,
  // A websocket's handshake is an HTTP request to the same host and port (RFC 6455).
  copypaste: ({ realtimeUrl }) => checkedRealtimeUrl(realtimeUrl).replace(/^ws/, "http"),
};

/**
 * The http(s) origin the browser's live sync opens its websocket to, for a page to start its
 * handshake early (`<link rel="preconnect">` takes no ws:// URL); null for a host that runs
 * without live sync, and for an unset Supabase project URL. Throws `LiveSyncSetupError` as
 * `connectOrigins` does.
 */
export function preconnectOrigin(host: HostLiveSync): string | null {
  const driver = realtimeDriverOf(host);
  return driver && PRECONNECT_ORIGIN[driver](host);
}

/**
 * The STUN servers `host` sets for a direct transfer, empty when it sets none: two devices then
 * connect only on one network. Throws `LiveSyncSetupError` for a list `StunUrls` refuses.
 */
export function stunServersOf(host: HostLiveSync): string[] {
  const parsed = v.safeParse(StunUrls, host.stunUrls ?? "");
  if (!parsed.success) throw new LiveSyncSetupError(`The STUN servers ${parsed.issues[0].message}`);
  return parsed.output;
}
