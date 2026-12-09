import { LiveSyncSetupError } from "@copypaste/client/live-sync-settings";
import { ApiError } from "#/shared/api";
import { reportClientError } from "#/shared/telemetry";
import type { NotLiveStatus } from "./realtime";
import { NoLiveSyncError } from "./realtime-clients";

/**
 * Reports a join that failed by the host's setup (`LiveSyncSetupError`) to the host's error
 * reporter, as it is the host's to fix, and returns the status any failed join leaves:
 * "unavailable" for that one, for a host that runs without live sync (`NoLiveSyncError`) and for
 * a server that grants none (`liveSyncUnavailable`), none tried again; "offline" for every other
 * failure, which may work next time.
 */
export function reportFailedJoin(
  error: unknown,
): Extract<NotLiveStatus, "unavailable" | "offline"> {
  if (error instanceof LiveSyncSetupError) {
    reportClientError(error, "live-sync");
    return "unavailable";
  }
  const noLiveSync =
    error instanceof NoLiveSyncError ||
    (error instanceof ApiError && error.code === "liveSyncUnavailable");
  return noLiveSync ? "unavailable" : "offline";
}
