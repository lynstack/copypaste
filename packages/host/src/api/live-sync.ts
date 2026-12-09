import { LiveSyncSetupError, liveSyncSettings } from "@copypaste/client/live-sync-settings";
import type { LiveSyncResponse } from "@copypaste/protocol/api";
import type { ShellConfig } from "../config";

/** What the live-sync route reads: the pages' settings, and the log a malformed one goes to. */
export type LiveSyncRouteConfig = Pick<ShellConfig, "client" | "log">;

/**
 * The live sync `config` sets up; null for a host that runs without it (`NO_LIVE_SYNC`, or no
 * driver named), and for one whose driver's settings a client can't reach it by
 * (`LiveSyncSetupError`: missing or malformed), which is logged (`live_sync_config_error`).
 */
function reachableLiveSync(config: LiveSyncRouteConfig): LiveSyncResponse["liveSync"] {
  try {
    return liveSyncSettings(config.client());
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
