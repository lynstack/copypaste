"use client";

import { liveSyncDayEnds } from "@copypaste/protocol/wire";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useSiteLimits } from "#/shared/api";
import { useLocale, useMessages } from "#/shared/i18n";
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

const noChange = () => () => {};
const localDay = () => new Date().toDateString();

/**
 * When the realtime server's day that holds `toldAt` (ms) ends, as this device's clock shows it,
 * worded: what its limits spent is given back by then.
 */
export function useLiveSyncBack(toldAt: number): string {
  const t = useMessages().clip.status;
  const { locale } = useLocale();
  const ends = new Date(liveSyncDayEnds(toldAt));
  // Read on each render: once its day has come here, the time alone names it.
  const today = useSyncExternalStore(noChange, localDay, () => "");
  const time = ends.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return t.dayEndsAt(time, Date.parse(ends.toDateString()) > Date.parse(today));
}

/** What the page says of one way live sync can be down, and what it offers then. */
type LiveSyncWords = {
  label: string;
  /** The label for a phone's header line. */
  short: string;
  hint: string;
  /** Whether the header shows it; else the text's footer alone says it, as no badge can help. */
  inHeader: boolean;
  /** Whether joining again can help now: the header offers Try again. */
  rejoins: boolean;
  /** Whether it may stay down for long: the text's footer offers `CheckForChanges`. */
  checks: boolean;
};

/** What the page says of each way live sync can be down, as told at `toldAt` (ms). */
export function useLiveSyncWords(toldAt: number): Record<NotLiveStatus, LiveSyncWords> {
  const t = useMessages().clip.status;
  const back = useLiveSyncBack(toldAt);
  // Live sync is full only on a channel joined under the site's known limits.
  const maxDevices = useSiteLimits()?.maxLiveDevices;
  const fullHint = maxDevices === undefined ? t.liveSyncOffHint : t.liveSyncFullHint(maxDevices);
  const short = t.liveSyncShort;
  const passing = { inHeader: true, rejoins: true, checks: false };
  const paused = { label: t.liveSyncPaused, short: short.paused, inHeader: true, checks: true };
  return {
    full: { label: t.liveSyncFull, short: short.full, hint: fullHint, ...passing },
    offline: { label: t.liveSyncOff, short: short.offline, hint: t.liveSyncOffHint, ...passing },
    addressFull: { ...paused, hint: t.liveSyncAddressFullHint, rejoins: true },
    addressSpent: { ...paused, hint: t.liveSyncAddressSpentHint(back), rejoins: false },
    siteSpent: { ...paused, hint: t.liveSyncSiteSpentHint(back), rejoins: false },
    unavailable: {
      label: t.liveSyncOff,
      short: short.unavailable,
      hint: t.liveSyncUnavailableHint,
      inHeader: false,
      rejoins: false,
      checks: true,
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
