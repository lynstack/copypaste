"use client";

import { useEffect, useEffectEvent } from "react";
import type { ChannelStatus, NotLiveStatus } from "#/shared/realtime";

/**
 * While live sync is off or full and the tab is shown, try to join again: the network may be
 * back, or a device may have left.
 */
export const REJOIN_MS = 30_000;
/** Each retry that fails again waits up to twice as long, up to this (see `backoffDelay`). */
export const REJOIN_MAX_MS = 5 * 60_000;

/** While off or full, a retry's own steps don't replace it; only its outcome does. */
export function statusWhileRecovering<S extends ChannelStatus>(current: S, next: S): S {
  if (current === "full") return next === "live" ? next : current;
  if (current === "offline" && next === "connecting") return current;
  return next;
}

/** How each status that can't deliver changes tries the join again, if it ever does. */
const RETRIES: Record<NotLiveStatus, { afterDelay: boolean; whenLookedAt: boolean }> = {
  full: { afterDelay: true, whenLookedAt: false },
  offline: { afterDelay: true, whenLookedAt: true },
  unavailable: { afterDelay: false, whenLookedAt: false },
};

/**
 * Runs only while the channel can't deliver changes (`status`); pass `null` otherwise. Catches up
 * each time the tab is looked at again, and tries the join again as `RETRIES` says, only while
 * the tab is shown. While live this does nothing: every join catches up instead.
 */
export function useRecoveryWhileNotLive(
  status: NotLiveStatus | null,
  /** Changes on every join attempt, so the next retry is scheduled after it. */
  attempt: number,
  events: { catchUp: () => void; rejoin: () => void; retryDelay: () => number },
) {
  const catchUp = useEffectEvent(events.catchUp);
  const rejoin = useEffectEvent(events.rejoin);
  const retryDelay = useEffectEvent(events.retryDelay);

  useEffect(() => {
    if (!status || !RETRIES[status].afterDelay) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const retryWhileShown = () => {
      clearTimeout(retry);
      if (document.visibilityState === "visible") retry = setTimeout(rejoin, retryDelay());
    };
    retryWhileShown();
    document.addEventListener("visibilitychange", retryWhileShown);
    return () => {
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", retryWhileShown);
    };
  }, [status, attempt]);

  useEffect(() => {
    if (!status) return;
    let lastCatchUp = 0;
    const catchUpWhenLookedAt = () => {
      // Focus and visibilitychange often fire together.
      if (document.visibilityState !== "visible" || Date.now() - lastCatchUp < 1_000) return;
      lastCatchUp = Date.now();
      catchUp();
      if (RETRIES[status].whenLookedAt) rejoin();
    };
    window.addEventListener("focus", catchUpWhenLookedAt);
    document.addEventListener("visibilitychange", catchUpWhenLookedAt);
    return () => {
      window.removeEventListener("focus", catchUpWhenLookedAt);
      document.removeEventListener("visibilitychange", catchUpWhenLookedAt);
    };
  }, [status]);
}
