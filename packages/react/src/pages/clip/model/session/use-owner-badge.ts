"use client";

import { useEffect, useState } from "react";
import type { ClipChannel } from "#/shared/realtime";

/** After a failed attempt to fetch this device's owner badge, try again this much later. */
export const BADGE_RETRY_MS = 15_000;

/**
 * Has `channel` carry this device's owner badge while `isOwner`, fetching it again every
 * `BADGE_RETRY_MS` until it arrives: a device that joined before creating the clip got its grant
 * without one.
 */
export function useOwnerBadge(channel: ClipChannel | null, isOwner: boolean) {
  const [badgeAttempt, setBadgeAttempt] = useState(0);
  useEffect(() => {
    if (!isOwner || !channel) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let canceled = false;
    channel.ensureOwnerBadge().catch(() => {
      if (!canceled) retry = setTimeout(() => setBadgeAttempt((n) => n + 1), BADGE_RETRY_MS);
    });
    return () => {
      canceled = true;
      clearTimeout(retry);
    };
  }, [channel, isOwner, badgeAttempt]);
}
