"use client";

import type { SiteLimits } from "@copypaste/core/limits";
import { useSyncExternalStore } from "react";
import { siteLimits } from "./clip-api";

/**
 * The site's limits as this tab's record holds them, asked for while none are held; null until
 * the server told them, and on the server, which renders no limit.
 */
export function useSiteLimits(): SiteLimits | null {
  return useSyncExternalStore(siteLimits.subscribe, siteLimits.get, () => null);
}
