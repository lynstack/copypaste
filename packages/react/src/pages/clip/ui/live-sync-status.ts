"use client";

import { useEffect, useState } from "react";
import { useSiteLimits } from "#/shared/api";
import { useMessages } from "#/shared/i18n";
import { isNotLive, type NotLiveStatus } from "#/shared/realtime";
import type { ClipSessionHandle } from "../model/session/use-clip-session";

/**
 * How long live sync stays down before the header offers Try again, so a channel that drops
 * and joins again at once only flips its badge.
 */
export const LIVE_SYNC_RETRY_AFTER_MS = 5_000;

/**
 * Why live sync isn't running where the page joins it (its clip, or the free name a new one waits
 * on); null while it runs or is joining, and for a page that joins none (`JOINS_CHANNEL`, and
 * read only). The header asks it.
 */
export function liveSyncDown({ channel }: ClipSessionHandle): NotLiveStatus | null {
  if (!channel.joins || !isNotLive(channel.status)) return null;
  return channel.status;
}

/**
 * What the page says of each way live sync can be down: its badge, the same short for a phone's
 * header line, the hint after it, and whether joining again can help (`actionable`: Try again)
 * or it is the server's setup, which the header leaves to the text's footer (`CheckForChanges`).
 */
export function useLiveSyncWords(): Record<
  NotLiveStatus,
  { label: string; short: string; hint: string; actionable: boolean }
> {
  const t = useMessages().clip.status;
  // Live sync is full only on a channel joined under the site's known limits.
  const maxDevices = useSiteLimits()?.maxLiveDevices;
  const fullHint = maxDevices === undefined ? t.liveSyncOffHint : t.liveSyncFullHint(maxDevices);
  const short = t.liveSyncShort;
  return {
    full: { label: t.liveSyncFull, short: short.full, hint: fullHint, actionable: true },
    offline: {
      label: t.liveSyncOff,
      short: short.offline,
      hint: t.liveSyncOffHint,
      actionable: true,
    },
    unavailable: {
      label: t.liveSyncOff,
      short: short.unavailable,
      hint: t.liveSyncUnavailableHint,
      actionable: false,
    },
  };
}

/** Whether `on` has held, unbroken, for `ms`: false again as soon as it stops. */
export function useHeldFor(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setHeld(true), ms);
    return () => {
      clearTimeout(timer);
      setHeld(false);
    };
  }, [on, ms]);
  return on && held;
}
