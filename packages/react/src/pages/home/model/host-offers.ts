import { useSyncExternalStore } from "react";
import { useSiteLimits } from "#/shared/api";
import { takesFiles } from "#/shared/config";
import type { HostOffers } from "#/shared/i18n";
import { hostRunsLiveSync } from "#/shared/realtime";

/** What only some sites do, which the home page speaks of once it knows this one does. */
export type HostOffer = keyof HostOffers;

/** The host's settings don't change while the page is open. */
const noChange = () => () => {};

/**
 * What this site offers of what only some do. Each is false until the page knows it (the server's
 * render, prerendered for every site, says neither): files once the site's limits say it takes
 * them, live sync once the browser reads the site's settings.
 */
export function useHostOffers(): HostOffers {
  const limits = useSiteLimits();
  const liveSync = useSyncExternalStore(noChange, hostRunsLiveSync, () => false);
  return { files: limits !== null && takesFiles(limits), liveSync };
}
