import {
  type HostLiveSync,
  LiveSyncSetupError,
  liveSyncSettings,
} from "@copypaste/client/live-sync-settings";
import type { LiveSyncResponse } from "@copypaste/protocol/api";
import type { ShellConfig } from "../config";

/** What the live-sync route reads: the pages' settings, and the log a malformed one goes to. */
export type LiveSyncRouteConfig = Pick<ShellConfig, "client" | "log">;

/** Whether `host` names any of live sync's settings: a site without live sync names none. */
const namesLiveSync = ({
  realtimeDriver,
  supabaseUrl,
  supabasePublishableKey,
  realtimeUrl,
}: HostLiveSync) =>
  [realtimeDriver, supabaseUrl, supabasePublishableKey, realtimeUrl].some(Boolean);

/**
 * The live sync `config` sets up; null when it names none, or names one a client can't reach
 * (`LiveSyncSetupError`), which is logged (`live_sync_config_error`).
 */
function reachableLiveSync(config: LiveSyncRouteConfig): LiveSyncResponse["liveSync"] {
  try {
    const client = config.client();
    if (!namesLiveSync(client)) return null;
    return liveSyncSettings(client);
  } catch (error) {
    if (!(error instanceof LiveSyncSetupError)) throw error;
    config.log("live_sync_config_error", { error });
    return null;
  }
}

/**
 * GET /api/live-sync on `config`: how a client other than the site's page (the CLI) reaches its
 * live sync, the same public settings the page gets. It reads nothing from the request, so a
 * framework may prerender its response at build, as `/api/version`: then its log line is the
 * build's.
 */
export function createLiveSync(config: LiveSyncRouteConfig) {
  return function getLiveSync(): Response {
    return Response.json({ liveSync: reachableLiveSync(config) } satisfies LiveSyncResponse);
  };
}
