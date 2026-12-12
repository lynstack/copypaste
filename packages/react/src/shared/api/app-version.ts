import { API_PATHS } from "@copypaste/core/paths";
import { AppVersion } from "@copypaste/protocol/api";
import * as v from "valibot";
import { apiPath } from "#/shared/config";

/** What the page reads of the response: the deployment alone, so an older server's still parses. */
const ReadVersion = v.pick(AppVersion, ["version"]);

/** Where the server says which deployment it runs. */
export const APP_VERSION_PATH = API_PATHS.version;

/**
 * The deployment the server runs now, or null when it can't tell: no name, or no usable response
 * (offline, an error status such as a locked site's, a malformed body). Bypasses the browser's
 * cache.
 */
export async function fetchAppVersion(): Promise<string | null> {
  try {
    const res = await fetch(apiPath(APP_VERSION_PATH), { cache: "no-store" });
    if (!res.ok) return null;
    const parsed = v.safeParse(ReadVersion, await res.json());
    return parsed.success ? parsed.output.version : null;
  } catch {
    return null;
  }
}

const mayBeNewerListeners = new Set<() => void>();

/** Tells `onServerMayBeNewer`'s listeners this tab met a response it couldn't make out. */
export function noteServerMayBeNewer(): void {
  for (const listener of mayBeNewerListeners) listener();
}

/**
 * Calls `listener` each time this tab meets a response of the API it can't make out
 * (`ApiError.outOfStep`): the server may run a newer deployment. Returns what stops it.
 */
export function onServerMayBeNewer(listener: () => void): () => void {
  mayBeNewerListeners.add(listener);
  return () => void mayBeNewerListeners.delete(listener);
}
